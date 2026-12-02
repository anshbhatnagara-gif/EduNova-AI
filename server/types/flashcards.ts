import type { AiLanguage, AiProviderName, ProviderPreference } from './ai';
import type {
  CardDifficulty,
  CardMasteryStatus,
  FlashcardReviewHistoryEntry,
} from './neurocore';

export type FlashcardLanguage = 'en' | 'hi';

export interface FlashcardStoredReviewEntry extends FlashcardReviewHistoryEntry {
  idempotencyKey?: string;
}

export interface FlashcardRecord {
  id: string;
  userId: string;
  deckTopic: string;
  front: string;
  back: string;
  language: FlashcardLanguage;
  difficulty: CardDifficulty;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  lapsed: boolean;
  masteryStatus: CardMasteryStatus;
  nextReviewDate: string;
  lastReviewedAt?: string;
  totalReviews: number;
  averageQuality: number;
  reviewHistory: FlashcardStoredReviewEntry[];
  scheduleDeferred?: boolean;
  sourceDocumentId?: string;
  providerUsed?: AiProviderName;
  model?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFlashcardInput {
  deckTopic: string;
  front: string;
  back: string;
  language: FlashcardLanguage;
  difficulty: CardDifficulty;
  sourceDocumentId?: string;
  providerUsed?: AiProviderName;
  model?: string;
}

export interface GenerateFlashcardsInput {
  topic?: string;
  sourceMaterial?: string;
  documentId?: string;
  pdfAccessToken?: string;
  count: number;
  difficulty: CardDifficulty;
  language: FlashcardLanguage;
  provider: ProviderPreference;
  existingFronts?: string[];
}

export interface GeneratedFlashcardDraft {
  deckTopic: string;
  front: string;
  back: string;
  difficulty: CardDifficulty;
  language: FlashcardLanguage;
}

export type FlashcardQueueBucket = 'due' | 'upcoming' | 'new';

export interface EnrichedFlashcard extends FlashcardRecord {
  reviewState: FlashcardQueueBucket;
  isDue: boolean;
  isNew: boolean;
  overdueHours: number;
  priorityScore: number;
}

export interface FlashcardSummaryStats {
  totalCards: number;
  dueCount: number;
  newCount: number;
  upcomingCount: number;
  masteredCount: number;
  reviewingCount: number;
  learningCount: number;
  masteryPercentage: number;
}

export interface FlashcardReviewResponse {
  card: FlashcardRecord;
  schedulingEngine: 'neurocore' | 'deferred-neurocore-offline';
  scheduleDeferred: boolean;
  requestId?: string;
}

export interface FlashcardRecommendationResponse {
  asOf: string;
  storageBackend: 'supabase' | 'server-store';
  stats: FlashcardSummaryStats;
  dailyWorkloadRecommendation: {
    dueReviewTarget: number;
    newCardsTarget: number;
    totalRecommendedToday: number;
    estimatedMinutes: number;
    guidance: string;
  };
  prioritizedQueue: EnrichedFlashcard[];
  weakDecks: Array<{
    deckTopic: string;
    totalCards: number;
    dueCount: number;
    hardOrLapsedCount: number;
    averageQuality: number;
    masteredCount: number;
  }>;
}

export type FlashcardsLanguagePref = AiLanguage;
