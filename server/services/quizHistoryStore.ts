import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getServerConfig } from '../config/env';
import type { AiProviderName } from '../types/ai';
import type {
  CreateQuizHistoryInput,
  QuizDifficulty,
  QuizFormat,
  QuizHistoryRecord,
  QuizLanguage,
  QuizQuestionReview,
} from '../types/quiz';

export type QuizStorageBackendKind = 'supabase' | 'server-store';

export interface QuizHistoryStore {
  listByUser: (
    userId: string,
    accessToken?: string,
  ) => Promise<{
    history: QuizHistoryRecord[];
    storageBackend: QuizStorageBackendKind;
  }>;
  getOwnedById: (
    userId: string,
    historyId: string,
    accessToken?: string,
  ) => Promise<{
    attempt: QuizHistoryRecord | null;
    storageBackend: QuizStorageBackendKind;
  }>;
  create: (
    userId: string,
    input: CreateQuizHistoryInput,
    accessToken?: string,
  ) => Promise<{
    attempt: QuizHistoryRecord;
    storageBackend: QuizStorageBackendKind;
  }>;
}

export interface QuizHistoryStoreOptions {
  storageFilePath?: string;
  enableSupabaseSync?: boolean;
  maxEntriesPerUser?: number;
}

interface SupabaseQuizHistoryRow {
  id: string;
  user_id: string;
  quiz_id: string;
  topic: string;
  question_format: QuizFormat;
  difficulty: QuizDifficulty;
  language: QuizLanguage;
  total_questions: number;
  correct_count: number;
  incorrect_count: number;
  unanswered_count: number;
  score_percentage: number;
  duration_seconds: number;
  performance_summary: string;
  reviews: QuizQuestionReview[];
  provider_used: AiProviderName | null;
  model: string | null;
  created_at: string;
}

const DEFAULT_STORAGE_PATH = path.resolve(
  process.cwd(),
  'server/data/quiz-history.json',
);

function mapSupabaseRow(row: SupabaseQuizHistoryRow): QuizHistoryRecord {
  return {
    id: row.id,
    userId: row.user_id,
    quizId: row.quiz_id,
    topic: row.topic,
    questionFormat: row.question_format,
    difficulty: row.difficulty,
    language: row.language,
    totalQuestions: row.total_questions,
    correctCount: row.correct_count,
    incorrectCount: row.incorrect_count,
    unansweredCount: row.unanswered_count,
    scorePercentage: row.score_percentage,
    durationSeconds: row.duration_seconds,
    performanceSummary: row.performance_summary,
    reviews: Array.isArray(row.reviews) ? row.reviews : [],
    providerUsed: row.provider_used ?? undefined,
    model: row.model ?? undefined,
    createdAt: row.created_at,
  };
}

function looksLikeJwt(token: string | undefined): boolean {
  return Boolean(token && token.split('.').length === 3);
}

export function createQuizHistoryStore(
  options: QuizHistoryStoreOptions = {},
): QuizHistoryStore {
  const storageFilePath = options.storageFilePath ?? DEFAULT_STORAGE_PATH;
  const maxEntriesPerUser = options.maxEntriesPerUser ?? 100;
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

  async function readLocalRecords(): Promise<QuizHistoryRecord[]> {
    try {
      const raw = await fs.readFile(storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as QuizHistoryRecord[]) : [];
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

  async function writeLocalRecords(records: QuizHistoryRecord[]): Promise<void> {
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
      restUrl: `${supabaseUrl.replace(/\/$/, '')}/rest/v1/quiz_history`,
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

      const json = (await response.json().catch(() => null)) as T;
      return { ok: true, data: json };
    } catch {
      return { ok: false };
    }
  }

  return {
    async listByUser(userId, accessToken) {
      const remote = await trySupabaseRequest<SupabaseQuizHistoryRow[]>(
        accessToken,
        `?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=${maxEntriesPerUser}`,
        { method: 'GET' },
      );

      if (remote.ok && Array.isArray(remote.data)) {
        return {
          history: remote.data.map(mapSupabaseRow),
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
        history: owned,
        storageBackend: 'server-store' as const,
      };
    },

    async getOwnedById(userId, historyId, accessToken) {
      const remote = await trySupabaseRequest<SupabaseQuizHistoryRow[]>(
        accessToken,
        `?id=eq.${encodeURIComponent(historyId)}&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
        { method: 'GET' },
      );

      if (remote.ok && Array.isArray(remote.data)) {
        return {
          attempt: remote.data[0] ? mapSupabaseRow(remote.data[0]) : null,
          storageBackend: 'supabase' as const,
        };
      }

      const all = await readLocalRecords();
      const found =
        all.find((item) => item.id === historyId && item.userId === userId) ??
        null;

      return {
        attempt: found,
        storageBackend: 'server-store' as const,
      };
    },

    async create(userId, input, accessToken) {
      const now = new Date().toISOString();
      const record: QuizHistoryRecord = {
        id: crypto.randomUUID(),
        userId,
        quizId: input.quizId,
        topic: input.topic.trim(),
        questionFormat: input.questionFormat,
        difficulty: input.difficulty,
        language: input.language,
        totalQuestions: input.totalQuestions,
        correctCount: input.correctCount,
        incorrectCount: input.incorrectCount,
        unansweredCount: input.unansweredCount,
        scorePercentage: input.scorePercentage,
        durationSeconds: input.durationSeconds,
        performanceSummary: input.performanceSummary,
        reviews: input.reviews,
        providerUsed: input.providerUsed,
        model: input.model,
        createdAt: now,
      };

      const remote = await trySupabaseRequest<SupabaseQuizHistoryRow[]>(
        accessToken,
        '?select=*',
        {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({
            id: record.id,
            user_id: userId,
            quiz_id: record.quizId,
            topic: record.topic,
            question_format: record.questionFormat,
            difficulty: record.difficulty,
            language: record.language,
            total_questions: record.totalQuestions,
            correct_count: record.correctCount,
            incorrect_count: record.incorrectCount,
            unanswered_count: record.unansweredCount,
            score_percentage: record.scorePercentage,
            duration_seconds: record.durationSeconds,
            performance_summary: record.performanceSummary,
            reviews: record.reviews,
            provider_used: record.providerUsed ?? null,
            model: record.model ?? null,
          }),
        },
      );

      if (remote.ok && Array.isArray(remote.data) && remote.data[0]) {
        return {
          attempt: mapSupabaseRow(remote.data[0]),
          storageBackend: 'supabase' as const,
        };
      }

      await enqueueWrite(async () => {
        const all = await readLocalRecords();
        const others = all.filter((item) => item.userId !== userId);
        const userHistory = all
          .filter((item) => item.userId === userId)
          .slice(0, maxEntriesPerUser - 1);

        await writeLocalRecords([record, ...userHistory, ...others]);
      });

      return {
        attempt: record,
        storageBackend: 'server-store' as const,
      };
    },
  };
}
