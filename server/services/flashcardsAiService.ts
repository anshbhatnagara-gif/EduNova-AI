import type { AiProviderName, AiTaskType, ProviderPreference } from '../types/ai';
import type {
  EnrichedFlashcard,
  FlashcardLanguage,
  FlashcardRecommendationResponse,
  FlashcardRecord,
  FlashcardSummaryStats,
  GeneratedFlashcardDraft,
} from '../types/flashcards';
import type { CardDifficulty } from '../types/neurocore';
import type { PdfChunk, StoredPdfDocument } from '../types/pdf';
import type { DualAiEngine } from './dualAiEngine';
import type { NeuroCoreClient } from './neurocoreClient';
import {
  deduplicateChunks,
  formatChunksForPrompt,
  preselectLargePdfCandidates,
  selectBalancedExcerpts,
  selectRelevantChunks,
} from './pdfChunker';

interface RawFlashcardItem {
  front?: unknown;
  question?: unknown;
  term?: unknown;
  back?: unknown;
  answer?: unknown;
  definition?: unknown;
  difficulty?: unknown;
}

const VALID_DIFFICULTIES = new Set<CardDifficulty>(['easy', 'medium', 'hard']);
const DIFFICULTY_WEIGHT: Record<CardDifficulty, number> = {
  hard: 20,
  medium: 10,
  easy: 0,
};

function stripJsonCodeFences(rawText: string): string {
  return rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function normalizeFrontKey(front: string): string {
  return front.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function getFlashcardLanguageInstruction(language: FlashcardLanguage): string {
  if (language === 'hi') {
    return 'LANGUAGE REQUIREMENT: Write every flashcard front (question/prompt) and back (answer) in clear, natural Hindi (Devanagari script), keeping essential mathematical formulas or technical symbols accurate.';
  }
  return 'LANGUAGE REQUIREMENT: Write every flashcard front (question/prompt) and back (answer) in clear, concise, student-friendly English.';
}

function selectFlashcardTaskType(params: {
  hasSourceOrPdf: boolean;
  difficulty: CardDifficulty;
  language: FlashcardLanguage;
}): AiTaskType {
  if (params.hasSourceOrPdf || params.difficulty === 'hard') {
    // Routes to Gemini primary in Auto mode for source-grounded or challenging decks
    return 'pdf';
  }
  // Fast standalone generation routes to Groq primary
  return 'quiz';
}

export function parseGeneratedFlashcardsJson(
  rawText: string,
  config: {
    deckTopic: string;
    defaultDifficulty: CardDifficulty;
    language: FlashcardLanguage;
    count: number;
    existingFronts?: string[];
  },
): GeneratedFlashcardDraft[] {
  const cleaned = stripJsonCodeFences(rawText);
  const jsonMatch = /\{[\s\S]*\}|\[[\s\S]*\]/.exec(cleaned);
  if (!jsonMatch) {
    throw new Error('AI did not return valid structured flashcard JSON.');
  }

  let parsed: { flashcards?: unknown[]; cards?: unknown[] } | unknown[];
  try {
    parsed = JSON.parse(jsonMatch[0]) as
      | { flashcards?: unknown[]; cards?: unknown[] }
      | unknown[];
  } catch {
    throw new Error('AI returned malformed JSON while generating flashcards.');
  }

  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.flashcards)
      ? parsed.flashcards
      : Array.isArray(parsed?.cards)
        ? parsed.cards
        : null;

  if (!list || list.length === 0) {
    throw new Error('AI response did not contain any flashcards.');
  }

  const seenFronts = new Set(
    (config.existingFronts ?? []).map((f) => normalizeFrontKey(f)),
  );
  const drafts: GeneratedFlashcardDraft[] = [];

  for (const raw of list) {
    const item = raw as RawFlashcardItem;
    if (!item || typeof item !== 'object') continue;

    const rawFront =
      typeof item.front === 'string'
        ? item.front
        : typeof item.question === 'string'
          ? item.question
          : typeof item.term === 'string'
            ? item.term
            : '';

    const rawBack =
      typeof item.back === 'string'
        ? item.back
        : typeof item.answer === 'string'
          ? item.answer
          : typeof item.definition === 'string'
            ? item.definition
            : '';

    const front = rawFront.trim();
    const back = rawBack.trim();
    const frontKey = normalizeFrontKey(front);

    if (front.length < 4 || back.length < 2 || seenFronts.has(frontKey)) {
      continue;
    }

    const rawDiff =
      typeof item.difficulty === 'string'
        ? item.difficulty.trim().toLowerCase()
        : '';
    const difficulty = VALID_DIFFICULTIES.has(rawDiff as CardDifficulty)
      ? (rawDiff as CardDifficulty)
      : config.defaultDifficulty;

    seenFronts.add(frontKey);
    drafts.push({
      deckTopic: config.deckTopic,
      front: front.slice(0, 1000),
      back: back.slice(0, 2000),
      difficulty,
      language: config.language,
    });

    if (drafts.length >= config.count) {
      break;
    }
  }

  if (drafts.length === 0) {
    throw new Error(
      'Unable to extract valid non-duplicate flashcards from AI output.',
    );
  }

  return drafts;
}

export function classifyFlashcards(
  cards: FlashcardRecord[],
  asOfIso?: string,
): {
  asOf: string;
  dueCards: EnrichedFlashcard[];
  newCards: EnrichedFlashcard[];
  upcomingCards: EnrichedFlashcard[];
  allEnriched: EnrichedFlashcard[];
  stats: FlashcardSummaryStats;
} {
  const asOfMs = asOfIso ? Date.parse(asOfIso) : Date.now();
  const safeAsOfMs = Number.isFinite(asOfMs) ? asOfMs : Date.now();
  const resolvedAsOf = new Date(safeAsOfMs).toISOString();

  const dueCards: EnrichedFlashcard[] = [];
  const newCards: EnrichedFlashcard[] = [];
  const upcomingCards: EnrichedFlashcard[] = [];
  const allEnriched: EnrichedFlashcard[] = [];

  let masteredCount = 0;
  let reviewingCount = 0;
  let learningCount = 0;

  for (const card of cards) {
    if (card.masteryStatus === 'mastered') masteredCount += 1;
    else if (card.masteryStatus === 'reviewing') reviewingCount += 1;
    else learningCount += 1;

    const isNew = card.totalReviews === 0;
    const dueMs = Date.parse(card.nextReviewDate);
    const overdueHours = Number.isFinite(dueMs)
      ? Math.round(((safeAsOfMs - dueMs) / 3_600_000) * 100) / 100
      : 0;

    const isDue = !isNew && (!Number.isFinite(dueMs) || dueMs <= safeAsOfMs);
    const reviewState = isNew ? 'new' : isDue ? 'due' : 'upcoming';

    const priorityScore =
      Math.round(
        ((isDue ? Math.max(0, overdueHours) : 0) +
          DIFFICULTY_WEIGHT[card.difficulty] +
          (3.0 - card.easeFactor) * 5.0 +
          (card.lapsed ? 15 : 0)) *
          100,
      ) / 100;

    const enriched: EnrichedFlashcard = {
      ...card,
      reviewState,
      isDue,
      isNew,
      overdueHours: isDue ? Math.max(0, overdueHours) : overdueHours,
      priorityScore,
    };

    allEnriched.push(enriched);
    if (reviewState === 'due') dueCards.push(enriched);
    else if (reviewState === 'new') newCards.push(enriched);
    else upcomingCards.push(enriched);
  }

  dueCards.sort(
    (a, b) =>
      b.priorityScore - a.priorityScore ||
      a.nextReviewDate.localeCompare(b.nextReviewDate) ||
      a.id.localeCompare(b.id),
  );
  newCards.sort(
    (a, b) =>
      DIFFICULTY_WEIGHT[b.difficulty] - DIFFICULTY_WEIGHT[a.difficulty] ||
      a.createdAt.localeCompare(b.createdAt),
  );
  upcomingCards.sort(
    (a, b) =>
      a.nextReviewDate.localeCompare(b.nextReviewDate) ||
      b.priorityScore - a.priorityScore,
  );

  const totalCards = cards.length;
  const stats: FlashcardSummaryStats = {
    totalCards,
    dueCount: dueCards.length,
    newCount: newCards.length,
    upcomingCount: upcomingCards.length,
    masteredCount,
    reviewingCount,
    learningCount,
    masteryPercentage:
      totalCards > 0 ? Math.round((masteredCount / totalCards) * 100) : 0,
  };

  return {
    asOf: resolvedAsOf,
    dueCards,
    newCards,
    upcomingCards,
    allEnriched,
    stats,
  };
}

export function buildFlashcardRecommendations(params: {
  cards: FlashcardRecord[];
  storageBackend: 'supabase' | 'server-store';
  asOf?: string;
}): FlashcardRecommendationResponse {
  const { asOf, dueCards, newCards, upcomingCards, stats } = classifyFlashcards(
    params.cards,
    params.asOf,
  );

  // Deduplicate prioritized review queue strictly by card ID (overdue/due first, then daily new batch)
  const dailyNewCap = 10;
  const seenIds = new Set<string>();
  const prioritizedQueue: EnrichedFlashcard[] = [];

  for (const card of dueCards) {
    if (!seenIds.has(card.id)) {
      seenIds.add(card.id);
      prioritizedQueue.push(card);
    }
  }
  for (const card of newCards.slice(0, dailyNewCap)) {
    if (!seenIds.has(card.id)) {
      seenIds.add(card.id);
      prioritizedQueue.push(card);
    }
  }

  const dueReviewTarget = dueCards.length;
  const newCardsTarget = Math.min(newCards.length, dailyNewCap);
  const totalRecommendedToday = dueReviewTarget + newCardsTarget;
  const estimatedMinutes =
    totalRecommendedToday > 0 ? Math.max(1, Math.ceil(totalRecommendedToday * 0.6)) : 0;

  let guidance: string;
  if (stats.totalCards === 0) {
    guidance =
      'No flashcards saved yet. Generate a topic or PDF deck to begin spaced-repetition practice.';
  } else if (totalRecommendedToday === 0) {
    guidance =
      'All cards are up to date! Check back on your next scheduled review date.';
  } else {
    guidance = `Review ${dueReviewTarget} due card(s) first (overdue and hard cards prioritized), followed by ${newCardsTarget} new card(s) (~${estimatedMinutes} min).`;
  }

  // Group weak decks by overdue & hard/lapsed counts
  const deckMap = new Map<
    string,
    {
      deckTopic: string;
      totalCards: number;
      dueCount: number;
      hardOrLapsedCount: number;
      qualitySum: number;
      reviewedCount: number;
      masteredCount: number;
    }
  >();

  for (const card of [...dueCards, ...newCards, ...upcomingCards]) {
    const key = card.deckTopic.trim().toLowerCase();
    const bucket = deckMap.get(key) ?? {
      deckTopic: card.deckTopic.trim(),
      totalCards: 0,
      dueCount: 0,
      hardOrLapsedCount: 0,
      qualitySum: 0,
      reviewedCount: 0,
      masteredCount: 0,
    };
    bucket.totalCards += 1;
    if (card.isDue) bucket.dueCount += 1;
    if (card.difficulty === 'hard' || card.lapsed) bucket.hardOrLapsedCount += 1;
    if (card.totalReviews > 0) {
      bucket.qualitySum += card.averageQuality;
      bucket.reviewedCount += 1;
    }
    if (card.masteryStatus === 'mastered') bucket.masteredCount += 1;
    deckMap.set(key, bucket);
  }

  const weakDecks = Array.from(deckMap.values())
    .map((b) => ({
      deckTopic: b.deckTopic,
      totalCards: b.totalCards,
      dueCount: b.dueCount,
      hardOrLapsedCount: b.hardOrLapsedCount,
      averageQuality:
        b.reviewedCount > 0
          ? Math.round((b.qualitySum / b.reviewedCount) * 100) / 100
          : 0,
      masteredCount: b.masteredCount,
    }))
    .sort(
      (a, b) =>
        b.dueCount - a.dueCount ||
        b.hardOrLapsedCount - a.hardOrLapsedCount ||
        a.averageQuality - b.averageQuality,
    );

  return {
    asOf,
    storageBackend: params.storageBackend,
    stats,
    dailyWorkloadRecommendation: {
      dueReviewTarget,
      newCardsTarget,
      totalRecommendedToday,
      estimatedMinutes,
      guidance,
    },
    prioritizedQueue,
    weakDecks,
  };
}

export function createFlashcardsAiService(
  engine: DualAiEngine,
  neurocoreClient?: NeuroCoreClient,
) {
  async function extractPdfSourceExcerpts(
    doc: StoredPdfDocument,
    focusTopic?: string,
  ): Promise<{ excerpts: string; matchedPages: number[]; usedBm25: boolean }> {
    const nonEmptyChunks = doc.chunks.filter((c) => c.text.trim().length > 0);
    if (nonEmptyChunks.length === 0) {
      throw new Error(
        'This PDF does not contain extractable text to generate flashcards from.',
      );
    }

    let selected: PdfChunk[] = [];
    let usedBm25 = false;

    if (focusTopic && neurocoreClient) {
      try {
        const candidates = preselectLargePdfCandidates(nonEmptyChunks, focusTopic, {
          maxCandidates: 500,
        });
        const ranked = await neurocoreClient.rankRetrieval({
          query: focusTopic.slice(0, 500),
          passages: candidates.map((c) => ({
            id: c.id,
            text: c.text.slice(0, 8000),
            pageNumber: c.pageNumber,
          })),
          topK: 8,
          minScore: 0.05,
        });
        const byId = new Map(candidates.map((c) => [c.id, c]));
        let totalChars = 0;
        for (const item of ranked.results) {
          const orig = byId.get(item.id);
          if (!orig) continue;
          if (selected.length >= 6 || totalChars + orig.text.length > 7500) {
            if (selected.length > 0) break;
          }
          selected.push(orig);
          totalChars += orig.text.length;
        }
        selected = deduplicateChunks(selected, true);
        usedBm25 = selected.length > 0;
      } catch {
        // Automatic fallback to local chunk selector
      }
    }

    if (selected.length === 0) {
      selected = deduplicateChunks(
        focusTopic
          ? selectRelevantChunks(nonEmptyChunks, focusTopic, {
              maxChunks: 6,
              maxChars: 7500,
              requireMatch: false,
            })
          : selectBalancedExcerpts(nonEmptyChunks, undefined, 7500),
        true,
      );
    }

    const matchedPages = Array.from(
      new Set(selected.map((c) => c.pageNumber)),
    ).sort((a, b) => a - b);

    return {
      excerpts: formatChunksForPrompt(selected),
      matchedPages,
      usedBm25,
    };
  }

  return {
    async generateFlashcards(params: {
      topic: string;
      sourceMaterial?: string;
      pdfDoc?: StoredPdfDocument;
      count: number;
      difficulty: CardDifficulty;
      language: FlashcardLanguage;
      provider: ProviderPreference;
      existingFronts?: string[];
    }): Promise<{
      cards: GeneratedFlashcardDraft[];
      providerUsed: AiProviderName;
      primaryProvider: AiProviderName;
      fallbackUsed: boolean;
      routingReason: string;
      model: string;
      matchedPages?: number[];
      usedBm25?: boolean;
    }> {
      let contextText = params.sourceMaterial?.trim() ?? '';
      let matchedPages: number[] | undefined;
      let usedBm25 = false;

      if (params.pdfDoc) {
        const extracted = await extractPdfSourceExcerpts(
          params.pdfDoc,
          params.topic,
        );
        contextText = extracted.excerpts;
        matchedPages = extracted.matchedPages;
        usedBm25 = extracted.usedBm25;
      }

      const taskType = selectFlashcardTaskType({
        hasSourceOrPdf: Boolean(contextText),
        difficulty: params.difficulty,
        language: params.language,
      });

      const avoidSamples = (params.existingFronts ?? [])
        .map((f) => f.trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, 10);

      const avoidInstruction =
        avoidSamples.length > 0
          ? `\nDo NOT repeat these existing card fronts:\n${avoidSamples.map((f, i) => `${i + 1}. ${f}`).join('\n')}`
          : '';

      const groundingRule = contextText
        ? 'STRICT GROUNDING: Create flashcards ONLY using facts found in the provided Source Excerpts. Do not fabricate facts.'
        : 'ACADEMIC ACCURACY: Create accurate, concise active-recall flashcards for exam preparation.';

      const systemPrompt = [
        `You are EduNova AI Flashcard Engine creating ${params.count} concise active-recall flashcards on "${params.topic}".`,
        `Target difficulty tier: "${params.difficulty}" (easy | medium | hard).`,
        getFlashcardLanguageInstruction(params.language),
        groundingRule,
        'Each card MUST have a focused question/prompt ("front") and a crisp, accurate answer ("back", 1-3 sentences max).',
        'OUTPUT FORMAT (STRICT JSON ONLY):',
        '{ "flashcards": [ { "front": "...", "back": "...", "difficulty": "medium" } ] }',
      ].join('\n\n');

      const userPrompt = contextText
        ? `Deck Topic: ${params.topic}\nCard Count: ${params.count}\nDifficulty: ${params.difficulty}${avoidInstruction}\n\nSource Excerpts:\n"""\n${contextText}\n"""\n\nGenerate the JSON flashcards now.`
        : `Deck Topic: ${params.topic}\nCard Count: ${params.count}\nDifficulty: ${params.difficulty}${avoidInstruction}\n\nGenerate the JSON flashcards now.`;

      const result = await engine.generateWithSystemPrompt({
        message: userPrompt,
        history: [],
        systemPrompt,
        provider: params.provider,
        taskType,
        mode: 'Exam Prep',
        language: params.language,
        routingMessage: contextText
          ? 'generate flashcards from pdf source'
          : 'generate concise study flashcards',
        maxTokens: params.count >= 12 ? 3072 : 2048,
      });

      const cards = parseGeneratedFlashcardsJson(result.reply, {
        deckTopic: params.topic,
        defaultDifficulty: params.difficulty,
        language: params.language,
        count: params.count,
        existingFronts: params.existingFronts,
      });

      return {
        cards,
        providerUsed: result.providerUsed,
        primaryProvider: result.primaryProvider,
        fallbackUsed: result.fallbackUsed,
        routingReason: usedBm25
          ? `${result.routingReason} (PDF excerpts ranked via NeuroCore BM25.)`
          : result.routingReason,
        model: result.model,
        matchedPages,
        usedBm25,
      };
    },
  };
}
