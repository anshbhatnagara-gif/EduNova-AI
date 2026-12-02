import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getServerConfig } from '../config/env';
import type { AiProviderName } from '../types/ai';
import type {
  CreateFlashcardInput,
  FlashcardLanguage,
  FlashcardRecord,
  FlashcardStoredReviewEntry,
} from '../types/flashcards';
import type { CardDifficulty, CardMasteryStatus } from '../types/neurocore';

export type FlashcardStorageBackendKind = 'supabase' | 'server-store';

export interface FlashcardScheduleUpdate {
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  lapsed: boolean;
  masteryStatus: CardMasteryStatus;
  nextReviewDate: string;
  lastReviewedAt: string;
  totalReviews: number;
  averageQuality: number;
  reviewHistory: FlashcardStoredReviewEntry[];
  scheduleDeferred?: boolean;
}

export interface FlashcardsStore {
  listByUser: (
    userId: string,
    accessToken?: string,
  ) => Promise<{
    cards: FlashcardRecord[];
    storageBackend: FlashcardStorageBackendKind;
  }>;
  getOwnedById: (
    userId: string,
    cardId: string,
    accessToken?: string,
  ) => Promise<{
    card: FlashcardRecord | null;
    storageBackend: FlashcardStorageBackendKind;
  }>;
  createMany: (
    userId: string,
    inputs: CreateFlashcardInput[],
    accessToken?: string,
  ) => Promise<{
    created: FlashcardRecord[];
    skippedDuplicates: number;
    storageBackend: FlashcardStorageBackendKind;
  }>;
  updateScheduleOwned: (
    userId: string,
    cardId: string,
    update: FlashcardScheduleUpdate,
    accessToken?: string,
  ) => Promise<{
    card: FlashcardRecord | null;
    storageBackend: FlashcardStorageBackendKind;
  }>;
  deleteOwned: (
    userId: string,
    cardId: string,
    accessToken?: string,
  ) => Promise<{
    deleted: boolean;
    storageBackend: FlashcardStorageBackendKind;
  }>;
}

export interface FlashcardsStoreOptions {
  storageFilePath?: string;
  enableSupabaseSync?: boolean;
  maxCardsPerUser?: number;
}

interface SupabaseFlashcardRow {
  id: string;
  user_id: string;
  deck_topic: string;
  front: string;
  back: string;
  language: FlashcardLanguage;
  difficulty: CardDifficulty;
  repetitions: number;
  interval_days: number;
  ease_factor: number | string;
  lapsed: boolean;
  mastery_status: CardMasteryStatus;
  next_review_date: string;
  last_reviewed_at: string | null;
  total_reviews: number;
  average_quality: number | string;
  review_history: FlashcardStoredReviewEntry[];
  source_document_id: string | null;
  provider_used: AiProviderName | null;
  model: string | null;
  created_at: string;
  updated_at: string;
}

const DEFAULT_STORAGE_PATH = path.resolve(
  process.cwd(),
  'server/data/flashcards.json',
);

function mapSupabaseRow(row: SupabaseFlashcardRow): FlashcardRecord {
  return {
    id: row.id,
    userId: row.user_id,
    deckTopic: row.deck_topic,
    front: row.front,
    back: row.back,
    language: row.language,
    difficulty: row.difficulty,
    repetitions: Number(row.repetitions),
    intervalDays: Number(row.interval_days),
    easeFactor: Number(row.ease_factor),
    lapsed: Boolean(row.lapsed),
    masteryStatus: row.mastery_status,
    nextReviewDate: row.next_review_date,
    lastReviewedAt: row.last_reviewed_at ?? undefined,
    totalReviews: Number(row.total_reviews),
    averageQuality: Number(row.average_quality),
    reviewHistory: Array.isArray(row.review_history) ? row.review_history : [],
    sourceDocumentId: row.source_document_id ?? undefined,
    providerUsed: row.provider_used ?? undefined,
    model: row.model ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeFrontKey(front: string): string {
  return front.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function looksLikeJwt(token: string | undefined): boolean {
  return Boolean(token && token.split('.').length === 3);
}

export function createFlashcardsStore(
  options: FlashcardsStoreOptions = {},
): FlashcardsStore {
  const storageFilePath = options.storageFilePath ?? DEFAULT_STORAGE_PATH;
  const maxCardsPerUser = options.maxCardsPerUser ?? 500;
  const allowSupabaseSync = options.enableSupabaseSync ?? true;

  let supabaseMissingTableUntil = 0;
  let writeQueue: Promise<unknown> = Promise.resolve();

  function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = writeQueue.then(task, task);
    writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async function readLocalRecords(): Promise<FlashcardRecord[]> {
    try {
      const raw = await fs.readFile(storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as FlashcardRecord[]) : [];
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

  async function writeLocalRecords(records: FlashcardRecord[]): Promise<void> {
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
      restUrl: `${supabaseUrl.replace(/\/$/, '')}/rest/v1/flashcards`,
      apikey: supabasePublishableKey,
    };
  }

  async function trySupabaseRequest<T>(
    accessToken: string | undefined,
    pathSuffix: string,
    init: RequestInit,
  ): Promise<{ ok: true; data: T } | { ok: false }> {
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
        return { ok: true, data: undefined as T };
      }

      const json = (await response.json().catch(() => null)) as T;
      return { ok: true, data: json };
    } catch {
      return { ok: false };
    }
  }

  return {
    async listByUser(userId, accessToken) {
      const remote = await trySupabaseRequest<SupabaseFlashcardRow[]>(
        accessToken,
        `?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=${maxCardsPerUser}`,
        { method: 'GET' },
      );

      if (remote.ok && Array.isArray(remote.data)) {
        return {
          cards: remote.data.map(mapSupabaseRow),
          storageBackend: 'supabase' as const,
        };
      }

      const all = await readLocalRecords();
      const owned = all
        .filter((c) => c.userId === userId)
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );

      return {
        cards: owned,
        storageBackend: 'server-store' as const,
      };
    },

    async getOwnedById(userId, cardId, accessToken) {
      const remote = await trySupabaseRequest<SupabaseFlashcardRow[]>(
        accessToken,
        `?id=eq.${encodeURIComponent(cardId)}&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
        { method: 'GET' },
      );

      if (remote.ok && Array.isArray(remote.data)) {
        return {
          card: remote.data[0] ? mapSupabaseRow(remote.data[0]) : null,
          storageBackend: 'supabase' as const,
        };
      }

      const all = await readLocalRecords();
      const card =
        all.find((c) => c.id === cardId && c.userId === userId) ?? null;

      return {
        card,
        storageBackend: 'server-store' as const,
      };
    },

    async createMany(userId, inputs, accessToken) {
      const existingResult = await this.listByUser(userId, accessToken);
      const existingFronts = new Set(
        existingResult.cards.map((c) => normalizeFrontKey(c.front)),
      );
      const existingIds = new Set(existingResult.cards.map((c) => c.id));

      const now = new Date().toISOString();
      const toInsert: FlashcardRecord[] = [];
      let skippedDuplicates = 0;

      for (const item of inputs) {
        const key = normalizeFrontKey(item.front);
        if (!key || existingFronts.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        existingFronts.add(key);

        let id = crypto.randomUUID();
        while (existingIds.has(id)) {
          id = crypto.randomUUID();
        }
        existingIds.add(id);

        toInsert.push({
          id,
          userId,
          deckTopic: item.deckTopic.trim().slice(0, 200),
          front: item.front.trim().slice(0, 1000),
          back: item.back.trim().slice(0, 2000),
          language: item.language,
          difficulty: item.difficulty,
          repetitions: 0,
          intervalDays: 0,
          easeFactor: 2.5,
          lapsed: false,
          masteryStatus: 'learning',
          nextReviewDate: now,
          totalReviews: 0,
          averageQuality: 0,
          reviewHistory: [],
          sourceDocumentId: item.sourceDocumentId,
          providerUsed: item.providerUsed,
          model: item.model,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (toInsert.length === 0) {
        return {
          created: [],
          skippedDuplicates,
          storageBackend: existingResult.storageBackend,
        };
      }

      const remote = await trySupabaseRequest<SupabaseFlashcardRow[]>(
        accessToken,
        '?select=*',
        {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(
            toInsert.map((rec) => ({
              id: rec.id,
              user_id: rec.userId,
              deck_topic: rec.deckTopic,
              front: rec.front,
              back: rec.back,
              language: rec.language,
              difficulty: rec.difficulty,
              repetitions: rec.repetitions,
              interval_days: rec.intervalDays,
              ease_factor: rec.easeFactor,
              lapsed: rec.lapsed,
              mastery_status: rec.masteryStatus,
              next_review_date: rec.nextReviewDate,
              total_reviews: rec.totalReviews,
              average_quality: rec.averageQuality,
              review_history: rec.reviewHistory,
              source_document_id: rec.sourceDocumentId ?? null,
              provider_used: rec.providerUsed ?? null,
              model: rec.model ?? null,
              created_at: rec.createdAt,
              updated_at: rec.updatedAt,
            })),
          ),
        },
      );

      if (remote.ok && Array.isArray(remote.data)) {
        return {
          created: remote.data.map(mapSupabaseRow),
          skippedDuplicates,
          storageBackend: 'supabase' as const,
        };
      }

      return enqueueWrite(async () => {
        const all = await readLocalRecords();
        const userCards = all.filter((c) => c.userId === userId);
        const others = all.filter((c) => c.userId !== userId);
        const mergedUser = [...toInsert, ...userCards].slice(0, maxCardsPerUser);
        await writeLocalRecords([...mergedUser, ...others]);

        return {
          created: toInsert,
          skippedDuplicates,
          storageBackend: 'server-store' as const,
        };
      });
    },

    async updateScheduleOwned(userId, cardId, update, accessToken) {
      const updatedAt = new Date().toISOString();

      const remote = await trySupabaseRequest<SupabaseFlashcardRow[]>(
        accessToken,
        `?id=eq.${encodeURIComponent(cardId)}&user_id=eq.${encodeURIComponent(userId)}&select=*`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            repetitions: update.repetitions,
            interval_days: update.intervalDays,
            ease_factor: update.easeFactor,
            lapsed: update.lapsed,
            mastery_status: update.masteryStatus,
            next_review_date: update.nextReviewDate,
            last_reviewed_at: update.lastReviewedAt,
            total_reviews: update.totalReviews,
            average_quality: update.averageQuality,
            review_history: update.reviewHistory,
            updated_at: updatedAt,
          }),
        },
      );

      if (remote.ok && Array.isArray(remote.data)) {
        return {
          card: remote.data[0] ? mapSupabaseRow(remote.data[0]) : null,
          storageBackend: 'supabase' as const,
        };
      }

      return enqueueWrite(async () => {
        const all = await readLocalRecords();
        const idx = all.findIndex(
          (c) => c.id === cardId && c.userId === userId,
        );
        if (idx === -1) {
          return {
            card: null,
            storageBackend: 'server-store' as const,
          };
        }

        const updated: FlashcardRecord = {
          ...all[idx],
          ...update,
          updatedAt,
        };
        all[idx] = updated;
        await writeLocalRecords(all);

        return {
          card: updated,
          storageBackend: 'server-store' as const,
        };
      });
    },

    async deleteOwned(userId, cardId, accessToken) {
      const remote = await trySupabaseRequest<SupabaseFlashcardRow[]>(
        accessToken,
        `?id=eq.${encodeURIComponent(cardId)}&user_id=eq.${encodeURIComponent(userId)}`,
        {
          method: 'DELETE',
          headers: { Prefer: 'return=representation' },
        },
      );

      if (remote.ok) {
        return {
          deleted: Array.isArray(remote.data) ? remote.data.length > 0 : true,
          storageBackend: 'supabase' as const,
        };
      }

      return enqueueWrite(async () => {
        const all = await readLocalRecords();
        const remaining = all.filter(
          (c) => !(c.id === cardId && c.userId === userId),
        );
        const deleted = remaining.length < all.length;
        if (deleted) {
          await writeLocalRecords(remaining);
        }
        return {
          deleted,
          storageBackend: 'server-store' as const,
        };
      });
    },
  };
}
