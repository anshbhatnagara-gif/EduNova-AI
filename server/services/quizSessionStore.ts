import crypto from 'node:crypto';
import type { StoredQuizSession } from '../types/quiz';

const MAX_QUIZ_SESSIONS = 100;
const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

function tokensMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface QuizSessionStore {
  save: (
    data: Omit<StoredQuizSession, 'quizId' | 'quizToken' | 'createdAt' | 'submittedAt'>,
  ) => StoredQuizSession;
  getAuthorized: (
    quizId: string,
    quizToken: string,
  ) => { session: StoredQuizSession | null; authorized: boolean };
  claimSubmission: (
    quizId: string,
    quizToken: string,
  ) =>
    | { status: 'claimed'; session: StoredQuizSession }
    | { status: 'already_submitted'; session: StoredQuizSession }
    | { status: 'unauthorized' };
  releaseSubmissionClaim: (quizId: string) => void;
  createRetakeSession: (
    quizId: string,
    quizToken: string,
  ) => StoredQuizSession | null;
}

export function createQuizSessionStore(): QuizSessionStore {
  const sessions = new Map<string, StoredQuizSession>();

  function pruneExpired(now = Date.now()) {
    for (const [id, session] of sessions.entries()) {
      if (now - session.createdAt > SESSION_TTL_MS) {
        sessions.delete(id);
      }
    }
    while (sessions.size > MAX_QUIZ_SESSIONS) {
      const oldestKey = sessions.keys().next().value;
      if (!oldestKey) break;
      sessions.delete(oldestKey);
    }
  }

  return {
    save(data) {
      pruneExpired();
      const quizId = crypto.randomUUID();
      const quizToken = crypto.randomBytes(24).toString('hex');
      const record: StoredQuizSession = {
        ...data,
        quizId,
        quizToken,
        createdAt: Date.now(),
      };
      sessions.set(quizId, record);
      return record;
    },

    getAuthorized(quizId, quizToken) {
      pruneExpired();
      const session = sessions.get(quizId) ?? null;
      if (!session) {
        return { session: null, authorized: false };
      }
      if (!quizToken || !tokensMatch(session.quizToken, quizToken)) {
        return { session: null, authorized: false };
      }
      return { session, authorized: true };
    },

    claimSubmission(quizId, quizToken) {
      const { session, authorized } = this.getAuthorized(quizId, quizToken);
      if (!session || !authorized) {
        return { status: 'unauthorized' };
      }
      if (session.submittedAt !== undefined) {
        return { status: 'already_submitted', session };
      }
      session.submittedAt = Date.now();
      return { status: 'claimed', session };
    },

    releaseSubmissionClaim(quizId) {
      const session = sessions.get(quizId);
      if (session) {
        session.submittedAt = undefined;
      }
    },

    createRetakeSession(quizId, quizToken) {
      const { session, authorized } = this.getAuthorized(quizId, quizToken);
      if (!session || !authorized) {
        return null;
      }
      return this.save({
        topic: session.topic,
        sourceMaterial: session.sourceMaterial,
        questionFormat: session.questionFormat,
        difficulty: session.difficulty,
        language: session.language,
        questionCount: session.questionCount,
        questions: session.questions.map((q) => ({
          ...q,
          options: [...q.options],
        })),
        providerUsed: session.providerUsed,
        primaryProvider: session.primaryProvider,
        fallbackUsed: session.fallbackUsed,
        routingReason: session.routingReason,
        model: session.model,
      });
    },
  };
}
