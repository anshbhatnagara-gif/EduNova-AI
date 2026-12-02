import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getServerConfig } from '../config/env';
import type { AiProviderName } from '../types/ai';
import type {
  CreateSavedNoteInput,
  NoteDetailLevel,
  NoteLanguage,
  NoteOutputStyle,
  SavedNoteRecord,
} from '../types/notes';

export type StorageBackendKind = 'supabase' | 'server-store';

export interface SavedNotesStore {
  listByUser: (
    userId: string,
    accessToken?: string,
  ) => Promise<{ notes: SavedNoteRecord[]; storageBackend: StorageBackendKind }>;
  create: (
    userId: string,
    input: CreateSavedNoteInput,
    accessToken?: string,
  ) => Promise<{ note: SavedNoteRecord; storageBackend: StorageBackendKind }>;
  deleteOwned: (
    userId: string,
    noteId: string,
    accessToken?: string,
  ) => Promise<{ deleted: boolean; storageBackend: StorageBackendKind }>;
}

export interface NotesStoreOptions {
  storageFilePath?: string;
  enableSupabaseSync?: boolean;
  maxNotesPerUser?: number;
}

interface SupabaseNoteRow {
  id: string;
  user_id: string;
  title: string;
  topic: string;
  source_material: string | null;
  style: NoteOutputStyle;
  language: NoteLanguage;
  detail_level: NoteDetailLevel;
  content: string;
  provider_used: AiProviderName | null;
  model: string | null;
  created_at: string;
  updated_at: string;
}

const DEFAULT_STORAGE_PATH = path.resolve(
  process.cwd(),
  'server/data/saved-notes.json',
);

function mapSupabaseRow(row: SupabaseNoteRow): SavedNoteRecord {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    topic: row.topic,
    sourceMaterial: row.source_material ?? '',
    style: row.style,
    language: row.language,
    detailLevel: row.detail_level,
    content: row.content,
    providerUsed: row.provider_used ?? undefined,
    model: row.model ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function looksLikeJwt(token: string | undefined): boolean {
  return Boolean(token && token.split('.').length === 3);
}

export function createSavedNotesStore(
  options: NotesStoreOptions = {},
): SavedNotesStore {
  const storageFilePath = options.storageFilePath ?? DEFAULT_STORAGE_PATH;
  const maxNotesPerUser = options.maxNotesPerUser ?? 100;
  const allowSupabaseSync = options.enableSupabaseSync ?? true;

  // Cooldown when the optional Supabase table hasn't been created yet
  let supabaseMissingTableUntil = 0;

  // Serialize local JSON read-modify-write mutations to prevent race conditions
  let writeQueue: Promise<unknown> = Promise.resolve();

  function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = writeQueue.then(task, task);
    writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async function readLocalRecords(): Promise<SavedNoteRecord[]> {
    try {
      const raw = await fs.readFile(storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as SavedNoteRecord[]) : [];
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        err.code === 'ENOENT'
      ) {
        return [];
      }
      return [];
    }
  }

  async function writeLocalRecords(records: SavedNoteRecord[]): Promise<void> {
    await fs.mkdir(path.dirname(storageFilePath), { recursive: true });
    const tempPath = `${storageFilePath}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(records, null, 2), 'utf8');
    await fs.rename(tempPath, storageFilePath);
  }

  function getSupabaseRestBase(): {
    restUrl: string;
    apikey: string;
  } | null {
    if (!allowSupabaseSync || Date.now() < supabaseMissingTableUntil) {
      return null;
    }
    const { supabaseUrl, supabasePublishableKey } = getServerConfig();
    if (!supabaseUrl || !supabasePublishableKey) {
      return null;
    }
    return {
      restUrl: `${supabaseUrl.replace(/\/$/, '')}/rest/v1/student_notes`,
      apikey: supabasePublishableKey,
    };
  }

  async function trySupabaseRequest<T>(
    accessToken: string | undefined,
    pathSuffix: string,
    init: RequestInit,
  ): Promise<{ ok: true; data: T; status: number } | { ok: false }> {
    if (!looksLikeJwt(accessToken)) {
      return { ok: false };
    }
    const base = getSupabaseRestBase();
    if (!base) {
      return { ok: false };
    }

    try {
      const response = await fetch(`${base.restUrl}${pathSuffix}`, {
        ...init,
        headers: {
          apikey: base.apikey,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        if (
          response.status === 404 ||
          text.includes('PGRST205') ||
          text.includes('42P01')
        ) {
          supabaseMissingTableUntil = Date.now() + 60_000;
        }
        return { ok: false };
      }

      if (response.status === 204) {
        return { ok: true, data: undefined as T, status: 204 };
      }

      const json = (await response.json().catch(() => null)) as T;
      return { ok: true, data: json, status: response.status };
    } catch {
      return { ok: false };
    }
  }

  return {
    async listByUser(userId: string, accessToken?: string) {
      const remote = await trySupabaseRequest<SupabaseNoteRow[]>(
        accessToken,
        `?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=${maxNotesPerUser}`,
        { method: 'GET' },
      );

      if (remote.ok && Array.isArray(remote.data)) {
        return {
          notes: remote.data.map(mapSupabaseRow),
          storageBackend: 'supabase' as const,
        };
      }

      const all = await readLocalRecords();
      const owned = all
        .filter((item) => item.userId === userId)
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );

      return {
        notes: owned,
        storageBackend: 'server-store' as const,
      };
    },

    async create(
      userId: string,
      input: CreateSavedNoteInput,
      accessToken?: string,
    ) {
      const now = new Date().toISOString();
      const newRecord: SavedNoteRecord = {
        id: crypto.randomUUID(),
        userId,
        title: input.title.trim(),
        topic: input.topic.trim(),
        sourceMaterial: input.sourceMaterial?.trim() ?? '',
        style: input.style,
        language: input.language,
        detailLevel: input.detailLevel,
        content: input.content,
        providerUsed: input.providerUsed,
        model: input.model,
        createdAt: now,
        updatedAt: now,
      };

      const remote = await trySupabaseRequest<SupabaseNoteRow[]>(
        accessToken,
        '?select=*',
        {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            id: newRecord.id,
            user_id: userId,
            title: newRecord.title,
            topic: newRecord.topic,
            source_material: newRecord.sourceMaterial,
            style: newRecord.style,
            language: newRecord.language,
            detail_level: newRecord.detailLevel,
            content: newRecord.content,
            provider_used: newRecord.providerUsed ?? null,
            model: newRecord.model ?? null,
          }),
        },
      );

      if (remote.ok && Array.isArray(remote.data) && remote.data[0]) {
        return {
          note: mapSupabaseRow(remote.data[0]),
          storageBackend: 'supabase' as const,
        };
      }

      await enqueueWrite(async () => {
        const all = await readLocalRecords();
        const others = all.filter((item) => item.userId !== userId);
        const userNotes = all
          .filter((item) => item.userId === userId)
          .slice(0, maxNotesPerUser - 1);

        await writeLocalRecords([newRecord, ...userNotes, ...others]);
      });

      return {
        note: newRecord,
        storageBackend: 'server-store' as const,
      };
    },

    async deleteOwned(userId: string, noteId: string, accessToken?: string) {
      const remote = await trySupabaseRequest<SupabaseNoteRow[]>(
        accessToken,
        `?id=eq.${encodeURIComponent(noteId)}&user_id=eq.${encodeURIComponent(userId)}&select=id`,
        {
          method: 'DELETE',
          headers: { Prefer: 'return=representation' },
        },
      );

      if (remote.ok) {
        const deleted = Array.isArray(remote.data) && remote.data.length > 0;
        return { deleted, storageBackend: 'supabase' as const };
      }

      const deleted = await enqueueWrite(async () => {
        const all = await readLocalRecords();
        const target = all.find(
          (item) => item.id === noteId && item.userId === userId,
        );
        if (!target) {
          return false;
        }
        const remaining = all.filter((item) => item.id !== noteId);
        await writeLocalRecords(remaining);
        return true;
      });

      return { deleted, storageBackend: 'server-store' as const };
    },
  };
}
