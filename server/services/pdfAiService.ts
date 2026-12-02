import type { AiLanguage, AiTaskType, ProviderPreference } from '../types/ai';
import type {
  PdfChatRequest,
  PdfChatResponse,
  PdfChunk,
  PdfNotesResponse,
  PdfQuizQuestion,
  PdfQuizResponse,
  PdfSummaryResponse,
  StoredPdfDocument,
} from '../types/pdf';
import type { DualAiEngine } from './dualAiEngine';
import type { NeuroCoreClient } from './neurocoreClient';
import {
  deduplicateChunks,
  formatChunksForPrompt,
  preselectLargePdfCandidates,
  selectBalancedExcerpts,
  selectRelevantChunks,
  tokenizeQuery,
} from './pdfChunker';

const QUICK_QUESTION_PATTERN =
  /^(what is|who is|define|when was|when did|meaning of|full form of|list)\b/i;

const DEEP_ANALYSIS_PATTERN =
  /summarize|summary|compare|contrast|analyze|explain in detail|relationship|architecture|derive|chapter|all\s+topics|overview/i;

const OVERVIEW_CHAT_PATTERN =
  /^(?:please\s+)?(?:give\s+(?:me\s+)?(?:an?\s+)?|provide\s+(?:an?\s+)?|write\s+(?:an?\s+)?)?(?:brief\s+|short\s+|full\s+|complete\s+)?(?:summary|overview|main\s+points?|key\s+takeaways?|topics?\s+covered)\b|what\s+is\s+this\s+(?:pdf|document|file)\s+about|इस\s+(?:पीडीएफ|दस्तावेज़)\s+(?:का\s+)?(?:सारांश|मुख्य\s+बिंदु)/i;

const CURRENT_PAGE_CHAT_PATTERN =
  /\b(?:this\s+page|current\s+page)\b|इस\s+(?:पृष्ठ|पेज)/i;

const DEVANAGARI_PATTERN = /[\u0900-\u097F]/;

const DEFAULT_RETRIEVAL_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_RETRIEVAL_CACHE_MAX_ENTRIES = 60;

interface CachedRetrievalEntry {
  chunks: PdfChunk[];
  usedBm25: boolean;
  retrievalMethod: 'bm25' | 'local-fallback' | 'insufficient-context';
  cachedAt: number;
}

function getLanguageInstruction(language: AiLanguage): string {
  if (language === 'hi') {
    return 'Write your entire response in clear, student-friendly Hindi (Devanagari script), keeping essential technical terms easy to understand.';
  }
  if (language === 'en') {
    return 'Write your entire response in clear, student-friendly English.';
  }
  return 'Respond in Hindi if the student wrote in Hindi/Hinglish, otherwise respond in clear student-friendly English.';
}

function isHindiPreferred(language: AiLanguage, text: string): boolean {
  if (language === 'hi') return true;
  if (language === 'en') return false;
  return DEVANAGARI_PATTERN.test(text);
}

function choosePdfChatTaskType(question: string): AiTaskType {
  const trimmed = question.trim();
  if (
    trimmed.length <= 95 &&
    !DEEP_ANALYSIS_PATTERN.test(trimmed) &&
    (QUICK_QUESTION_PATTERN.test(trimmed) || trimmed.split(/\s+/).length <= 12)
  ) {
    return 'chat'; // Routes to Groq primary for quick questions
  }
  return 'pdf'; // Routes to Gemini primary for deep document understanding
}

function getMatchedPageNumbers(
  chunks: Array<{ pageNumber: number }>,
): number[] {
  return Array.from(new Set(chunks.map((c) => c.pageNumber))).sort(
    (a, b) => a - b,
  );
}

function resolveEffectiveRetrievalQuery(
  question: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
): { query: string; tokens: string[]; isOverview: boolean } {
  const trimmed = question.trim();
  if (OVERVIEW_CHAT_PATTERN.test(trimmed)) {
    return {
      query: trimmed,
      tokens: tokenizeQuery(trimmed),
      isOverview: true,
    };
  }

  const directTokens = tokenizeQuery(trimmed);
  if (directTokens.length >= 2) {
    return { query: trimmed, tokens: directTokens, isOverview: false };
  }

  // Enrich short conversational follow-ups with the last substantive user question
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const turn = history[i];
    if (turn.role === 'user') {
      const priorTokens = tokenizeQuery(turn.content);
      if (priorTokens.length > 0) {
        const combined = `${turn.content.trim()} ${trimmed}`.slice(0, 500);
        return {
          query: combined,
          tokens: Array.from(new Set([...directTokens, ...priorTokens])),
          isOverview: false,
        };
      }
    }
  }

  return { query: trimmed, tokens: directTokens, isOverview: false };
}

/**
 * Verifies every page reference emitted by an LLM against allowed excerpt pages and
 * document bounds, removing fabricated page citations so untrusted references never leak.
 */
export function verifyAndSanitizeCitations(
  rawText: string,
  allowedPages: Set<number>,
  totalPageCount: number,
): { sanitizedText: string; citedPages: number[]; removedInvalidCount: number } {
  const citedPages = new Set<number>();
  let removedInvalidCount = 0;

  const isValidPage = (p: number): boolean =>
    Number.isInteger(p) &&
    p >= 1 &&
    p <= totalPageCount &&
    allowedPages.has(p);

  // 1. Sanitize bracketed citations: [Page 2], [Pages 1, 2], [Page 2 | Chunk p2-c0], [पृष्ठ 2]
  let sanitized = rawText.replace(
    /\[\s*(Pages?|पृष्ठ)\s*([^\]]+?)\s*\]/gi,
    (_full, label: string, body: string) => {
      const nums = Array.from(body.matchAll(/\d{1,5}/g)).map((m) =>
        Number.parseInt(m[0], 10),
      );
      if (nums.length === 0) {
        return `[${label} ${body}]`;
      }
      const validNums = Array.from(new Set(nums.filter(isValidPage)));
      removedInvalidCount += nums.length - validNums.length;
      for (const n of validNums) citedPages.add(n);

      if (validNums.length === 0) {
        return '';
      }
      const isHindi = label === 'पृष्ठ';
      const prefix = isHindi
        ? 'पृष्ठ'
        : validNums.length > 1
          ? 'Pages'
          : 'Page';
      return `[${prefix} ${validNums.join(', ')}]`;
    },
  );

  // 2. Sanitize unbracketed inline citations such as "Page 99" or "पृष्ठ 88" (Unicode-aware boundary)
  sanitized = sanitized.replace(
    /(?<![\p{L}\p{M}\p{N}_])(Pages?|पृष्ठ)\s+(\d{1,5})(?![\p{L}\p{M}\p{N}_])/giu,
    (full, _label: string, numStr: string) => {
      const num = Number.parseInt(numStr, 10);
      if (isValidPage(num)) {
        citedPages.add(num);
        return full;
      }
      removedInvalidCount += 1;
      return 'the uploaded document';
    },
  );

  sanitized = sanitized
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    sanitizedText: sanitized,
    citedPages: Array.from(citedPages).sort((a, b) => a - b),
    removedInvalidCount,
  };
}

export function parseQuizQuestionsJson(
  rawText: string,
  allowedPages?: Set<number>,
  totalPageCount?: number,
): PdfQuizQuestion[] {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const jsonMatch = /\{[\s\S]*\}|\[[\s\S]*\]/.exec(cleaned);
  if (!jsonMatch) {
    throw new Error('AI did not return valid structured quiz JSON.');
  }

  const parsed = JSON.parse(jsonMatch[0]) as
    | { questions?: unknown[] }
    | unknown[];
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.questions)
      ? parsed.questions
      : null;

  if (!list || list.length === 0) {
    throw new Error('Quiz JSON did not contain any questions.');
  }

  const validQuestions: PdfQuizQuestion[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i] as Record<string, unknown>;
    if (
      !item ||
      typeof item.question !== 'string' ||
      !Array.isArray(item.options) ||
      item.options.length !== 4 ||
      !item.options.every((opt) => typeof opt === 'string' && opt.trim().length > 0)
    ) {
      continue;
    }

    const rawIndex = Number(item.correctIndex);
    const correctIndex =
      Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex < 4
        ? rawIndex
        : 0;

    let explanation =
      typeof item.explanation === 'string' && item.explanation.trim().length > 0
        ? item.explanation.trim()
        : 'Verified from the uploaded PDF excerpts.';

    if (allowedPages && totalPageCount) {
      explanation = verifyAndSanitizeCitations(
        explanation,
        allowedPages,
        totalPageCount,
      ).sanitizedText;
    }

    let sourcePage: number | undefined;
    if (typeof item.sourcePage === 'number' && Number.isFinite(item.sourcePage)) {
      const candidatePage = Math.max(1, Math.round(item.sourcePage));
      const inRange = !totalPageCount || candidatePage <= totalPageCount;
      const inAllowed = !allowedPages || allowedPages.has(candidatePage);
      if (inRange && inAllowed) {
        sourcePage = candidatePage;
      }
    }

    validQuestions.push({
      id: `q-${i + 1}`,
      question: item.question.trim(),
      options: (item.options as string[]).map((opt) => opt.trim()),
      correctIndex,
      explanation,
      sourcePage,
    });
  }

  if (validQuestions.length === 0) {
    throw new Error('Could not parse valid multiple-choice questions from AI output.');
  }

  return validQuestions;
}

export function createPdfAiService(
  engine: DualAiEngine,
  neurocoreClient?: NeuroCoreClient,
) {
  const retrievalCache = new Map<string, CachedRetrievalEntry>();

  function getCachedEntry(key: string): CachedRetrievalEntry | null {
    const entry = retrievalCache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.cachedAt > DEFAULT_RETRIEVAL_CACHE_TTL_MS) {
      retrievalCache.delete(key);
      return null;
    }
    return entry;
  }

  function setCachedEntry(key: string, entry: CachedRetrievalEntry): void {
    while (retrievalCache.size >= DEFAULT_RETRIEVAL_CACHE_MAX_ENTRIES) {
      const oldestKey = retrievalCache.keys().next().value;
      if (!oldestKey) break;
      retrievalCache.delete(oldestKey);
    }
    retrievalCache.set(key, entry);
  }

  async function selectChunksHybrid(
    doc: StoredPdfDocument,
    query: string,
    options: {
      currentPage?: number;
      maxChunks?: number;
      maxChars?: number;
      requireMatch?: boolean;
    } = {},
  ): Promise<{
    chunks: PdfChunk[];
    usedBm25: boolean;
    retrievalMethod: 'bm25' | 'local-fallback' | 'insufficient-context';
  }> {
    const maxChunks = options.maxChunks ?? 5;
    const maxChars = options.maxChars ?? 6000;
    const requireMatch = options.requireMatch ?? true;

    const nonEmptyChunks = doc.chunks.filter((c) => c.text.trim().length > 0);
    if (nonEmptyChunks.length === 0) {
      return {
        chunks: [],
        usedBm25: false,
        retrievalMethod: 'insufficient-context',
      };
    }

    const queryTokens = tokenizeQuery(query);
    if (queryTokens.length === 0 && requireMatch) {
      return {
        chunks: [],
        usedBm25: false,
        retrievalMethod: 'insufficient-context',
      };
    }

    const cacheKey = [
      doc.id,
      doc.uploadedAt,
      options.currentPage ?? 0,
      maxChunks,
      maxChars,
      requireMatch ? '1' : '0',
      query.normalize('NFC').trim().toLowerCase(),
    ].join('::');

    const cached = getCachedEntry(cacheKey);
    if (cached) {
      return {
        chunks: cached.chunks,
        usedBm25: cached.usedBm25,
        retrievalMethod: cached.retrievalMethod,
      };
    }

    if (neurocoreClient) {
      try {
        // For huge (>500 chunk) PDFs, pre-filter relevant & spread candidates in JS so
        // late-page matches remain eligible within a single 500-passage BM25 request.
        const candidatePool = preselectLargePdfCandidates(nonEmptyChunks, query, {
          currentPage: options.currentPage,
          maxCandidates: 500,
        });

        const ranked = await neurocoreClient.rankRetrieval({
          query: query.slice(0, 500),
          passages: candidatePool.map((chunk) => ({
            id: chunk.id,
            text: chunk.text.slice(0, 8000),
            pageNumber: chunk.pageNumber,
            metadata: { chunkIndex: chunk.chunkIndex },
          })),
          topK: Math.min(12, Math.max(8, maxChunks + 3)),
          minScore: 0.05,
        });

        if (!ranked || !Array.isArray(ranked.results)) {
          throw new Error('Malformed BM25 response');
        }

        const chunkById = new Map(candidatePool.map((c) => [c.id, c]));
        const topScore = ranked.results[0]?.score ?? 0;
        const absThreshold = candidatePool.length <= 5 ? 0.05 : 0.12;
        const minRelativeScore = Math.max(absThreshold, topScore * 0.35);

        const rawSelected: PdfChunk[] = [];
        let totalChars = 0;

        for (const item of ranked.results) {
          const orig = chunkById.get(item.id);
          if (!orig) continue;
          if (!Number.isFinite(item.score) || item.score < minRelativeScore) {
            continue;
          }
          if (rawSelected.length >= maxChunks || totalChars + orig.text.length > maxChars) {
            if (rawSelected.length > 0) break;
          }
          rawSelected.push(orig);
          totalChars += orig.text.length;
        }

        const selected = deduplicateChunks(rawSelected, true);

        if (selected.length > 0) {
          const out: CachedRetrievalEntry = {
            chunks: selected,
            usedBm25: true,
            retrievalMethod: 'bm25',
            cachedAt: Date.now(),
          };
          setCachedEntry(cacheKey, out);
          return out;
        }

        // Valid empty BM25 search with match requirement -> insufficient context (do not hallucinate)
        if (requireMatch) {
          const out: CachedRetrievalEntry = {
            chunks: [],
            usedBm25: true,
            retrievalMethod: 'insufficient-context',
            cachedAt: Date.now(),
          };
          setCachedEntry(cacheKey, out);
          return out;
        }
      } catch {
        // Fallback automatically to local lexical chunk selector when NeuroCore fails/times out
      }
    }

    const fallbackChunks = selectRelevantChunks(nonEmptyChunks, query, {
      currentPage: options.currentPage,
      maxChunks,
      maxChars,
      requireMatch,
      minScore: requireMatch ? 2.5 : 0,
    });

    const retrievalMethod =
      fallbackChunks.length > 0 ? 'local-fallback' : 'insufficient-context';

    const fallbackEntry: CachedRetrievalEntry = {
      chunks: fallbackChunks,
      usedBm25: false,
      retrievalMethod,
      cachedAt: Date.now(),
    };
    setCachedEntry(cacheKey, fallbackEntry);
    return fallbackEntry;
  }

  async function selectFocusedOrBalancedExcerpts(
    doc: StoredPdfDocument,
    topic: string | undefined,
    maxChars: number,
  ): Promise<{ chunks: PdfChunk[]; usedBm25: boolean }> {
    let chunks: PdfChunk[] = [];
    let usedBm25 = false;

    if (topic) {
      const ranked = await selectChunksHybrid(doc, topic, {
        maxChunks: 7,
        maxChars,
        requireMatch: false,
      });
      chunks = ranked.chunks;
      usedBm25 = ranked.usedBm25;
    }

    if (chunks.length === 0) {
      chunks = deduplicateChunks(
        selectBalancedExcerpts(doc.chunks, topic, maxChars),
        true,
      );
    }

    return { chunks, usedBm25 };
  }

  return {
    async answerQuestion(
      doc: StoredPdfDocument,
      request: PdfChatRequest,
    ): Promise<PdfChatResponse> {
      const nonEmptyChunks = doc.chunks.filter((c) => c.text.trim().length > 0);
      if (nonEmptyChunks.length === 0) {
        throw new Error(
          'This PDF does not contain extractable text to answer questions from.',
        );
      }

      const { query: effectiveQuery, isOverview } =
        resolveEffectiveRetrievalQuery(request.question, request.history);

      let chunks: PdfChunk[];
      let usedBm25 = false;
      let retrievalMethod:
        | 'bm25'
        | 'local-fallback'
        | 'balanced-excerpts'
        | 'insufficient-context';

      if (
        request.currentPage !== undefined &&
        CURRENT_PAGE_CHAT_PATTERN.test(request.question)
      ) {
        chunks = deduplicateChunks(
          nonEmptyChunks.filter((c) => c.pageNumber === request.currentPage),
          true,
        ).slice(0, 5);
        retrievalMethod =
          chunks.length > 0 ? 'balanced-excerpts' : 'insufficient-context';
      } else if (isOverview) {
        chunks = deduplicateChunks(
          selectBalancedExcerpts(nonEmptyChunks, undefined, 6000),
          true,
        );
        retrievalMethod = 'balanced-excerpts';
      } else {
        const ranked = await selectChunksHybrid(doc, effectiveQuery, {
          currentPage: request.currentPage,
          maxChunks: 5,
          maxChars: 6000,
          requireMatch: true,
        });
        chunks = ranked.chunks;
        usedBm25 = ranked.usedBm25;
        retrievalMethod = ranked.retrievalMethod;
      }

      if (chunks.length === 0) {
        const hindi = isHindiPreferred(request.language, request.question);
        return {
          reply: hindi
            ? 'क्षमा करें, अपलोड किए गए PDF के उपलब्ध पृष्ठों में इस प्रश्न का उत्तर देने के लिए प्रासंगिक जानकारी नहीं मिली।'
            : 'I could not find relevant information in the uploaded PDF to answer that question.',
          providerUsed: usedBm25 ? 'neurocore' : 'gemini',
          primaryProvider: usedBm25 ? 'neurocore' : 'gemini',
          fallbackUsed: Boolean(neurocoreClient && !usedBm25),
          routingReason:
            'No passages in the uploaded PDF met the relevance threshold for this question.',
          model: usedBm25 ? 'neurocore-bm25' : 'local-retrieval',
          matchedPages: [],
          citedPages: [],
          retrievedChunkIds: [],
          retrievalMethod: 'insufficient-context',
          hybridUsed: false,
          enginesInvolved: usedBm25 ? ['neurocore'] : [],
        };
      }

      const excerpts = formatChunksForPrompt(chunks);
      const matchedPages = getMatchedPageNumbers(chunks);
      const retrievedChunkIds = chunks.map((c) => c.id);
      const allowedPageSet = new Set(matchedPages);
      const taskType = choosePdfChatTaskType(request.question);

      const systemPrompt = [
        `You are EduNova AI PDF Assistant helping a student study "${doc.fileName}" (${doc.pageCount} pages).`,
        'STRICT GROUNDING RULE: Answer ONLY using the PDF excerpts provided below. Never use outside facts, external knowledge, or assumptions not directly supported by these excerpts.',
        `CITATION RULE: Cite only from these verified excerpt page numbers: [${matchedPages.join(', ')}]. Use format [Page X]. NEVER invent or reference any other page number.`,
        'If the provided excerpts do not contain enough information to answer the question, explicitly state: "I could not find that information in the uploaded PDF." and do NOT cite a page.',
        getLanguageInstruction(request.language),
      ].join(' ');

      const userPrompt = [
        `Uploaded PDF Excerpts (Available Pages: ${matchedPages.join(', ')}):`,
        excerpts,
        '',
        `Student Question: ${request.question}`,
      ].join('\n');

      const result = await engine.generateWithSystemPrompt({
        message: userPrompt,
        history: request.history,
        systemPrompt,
        provider: request.provider,
        taskType,
        mode: 'Concept Tutor',
        language: request.language,
        routingMessage: request.question,
      });

      const verified = verifyAndSanitizeCitations(
        result.reply,
        allowedPageSet,
        doc.pageCount,
      );

      const claimsUnavailable =
        /could not find that information|not found in the (uploaded )?pdf|not mentioned in the (provided )?excerpts|इस प्रश्न का उत्तर.*नहीं मिली/i.test(
          verified.sanitizedText,
        );

      const safeMatchedPages =
        claimsUnavailable && verified.citedPages.length === 0 ? [] : matchedPages;

      return {
        reply: verified.sanitizedText,
        providerUsed: result.providerUsed,
        primaryProvider: result.primaryProvider,
        fallbackUsed: result.fallbackUsed,
        routingReason: usedBm25
          ? `${result.routingReason} (Grounded via NeuroCore BM25 retrieval.)`
          : result.routingReason,
        model: result.model,
        matchedPages: safeMatchedPages,
        citedPages: verified.citedPages,
        retrievedChunkIds,
        retrievalMethod,
        ...(usedBm25
          ? {
              hybridUsed: true,
              enginesInvolved: ['neurocore', result.providerUsed],
            }
          : {}),
      };
    },

    async generateSummary(
      doc: StoredPdfDocument,
      options: { provider: ProviderPreference; language: AiLanguage },
    ): Promise<PdfSummaryResponse> {
      const excerptsChunks = deduplicateChunks(
        selectBalancedExcerpts(doc.chunks, undefined, 8500),
        true,
      );
      if (excerptsChunks.length === 0) {
        throw new Error(
          'This PDF does not contain extractable text to summarize.',
        );
      }

      const excerpts = formatChunksForPrompt(excerptsChunks);
      const matchedPages = getMatchedPageNumbers(excerptsChunks);
      const allowedPageSet = new Set(matchedPages);

      const systemPrompt = [
        `You are EduNova AI summarizing the uploaded study PDF "${doc.fileName}" (${doc.pageCount} pages).`,
        `Base every point strictly on the provided PDF excerpts and cite only pages [${matchedPages.join(', ')}] using [Page X]. Never fabricate page numbers.`,
        'Format cleanly in Markdown with these three sections:',
        '1. ## Chapter & Section Summaries',
        '2. ## Important Points & Key Takeaways',
        '3. ## Difficult Concepts Explained Simply',
        getLanguageInstruction(options.language),
      ].join('\n');

      const result = await engine.generateWithSystemPrompt({
        message: `Create a structured study summary of these PDF excerpts:\n\n${excerpts}`,
        systemPrompt,
        provider: options.provider,
        taskType: 'pdf',
        mode: 'Step-by-Step',
        language: options.language,
        routingMessage: 'summarize document pdf chapter by chapter',
      });

      const verified = verifyAndSanitizeCitations(
        result.reply,
        allowedPageSet,
        doc.pageCount,
      );

      return {
        summary: verified.sanitizedText,
        providerUsed: result.providerUsed,
        primaryProvider: result.primaryProvider,
        fallbackUsed: result.fallbackUsed,
        routingReason: result.routingReason,
        model: result.model,
        matchedPages,
        citedPages: verified.citedPages,
        retrievedChunkIds: excerptsChunks.map((c) => c.id),
      };
    },

    async generateNotes(
      doc: StoredPdfDocument,
      options: {
        focusTopic?: string;
        language: AiLanguage;
        provider: ProviderPreference;
      },
    ): Promise<PdfNotesResponse> {
      const topic = options.focusTopic?.trim();
      const { chunks: excerptsChunks, usedBm25 } =
        await selectFocusedOrBalancedExcerpts(doc, topic, 8000);

      if (excerptsChunks.length === 0) {
        throw new Error(
          'This PDF does not contain extractable text to create notes from.',
        );
      }

      const excerpts = formatChunksForPrompt(excerptsChunks);
      const matchedPages = getMatchedPageNumbers(excerptsChunks);
      const allowedPageSet = new Set(matchedPages);

      const focusInstruction = topic
        ? `Focus especially on this topic: "${topic}".`
        : 'Cover the core topics across the sampled pages.';

      const systemPrompt = [
        `You are EduNova AI creating structured study notes from "${doc.fileName}".`,
        `Use ONLY facts from the provided PDF excerpts and cite only pages [${matchedPages.join(', ')}] using [Page X]. Never fabricate page numbers.`,
        focusInstruction,
        'Format in clean Markdown with headings, bold key terms, bullet lists, and a quick revision checklist.',
        getLanguageInstruction(options.language),
      ].join('\n');

      const result = await engine.generateWithSystemPrompt({
        message: `Generate student-friendly revision notes from these PDF excerpts:\n\n${excerpts}`,
        systemPrompt,
        provider: options.provider,
        taskType: 'pdf',
        mode: 'Concept Tutor',
        language: options.language,
        routingMessage: 'generate structured notes from pdf document',
      });

      const verified = verifyAndSanitizeCitations(
        result.reply,
        allowedPageSet,
        doc.pageCount,
      );

      return {
        notes: verified.sanitizedText,
        providerUsed: result.providerUsed,
        primaryProvider: result.primaryProvider,
        fallbackUsed: result.fallbackUsed,
        routingReason: usedBm25
          ? `${result.routingReason} (Focused via NeuroCore BM25 retrieval.)`
          : result.routingReason,
        model: result.model,
        matchedPages,
        citedPages: verified.citedPages,
        retrievedChunkIds: excerptsChunks.map((c) => c.id),
      };
    },

    async generateQuiz(
      doc: StoredPdfDocument,
      options: {
        focusTopic?: string;
        questionCount: number;
        language: AiLanguage;
        provider: ProviderPreference;
      },
    ): Promise<PdfQuizResponse> {
      const topic = options.focusTopic?.trim();
      const { chunks: excerptsChunks, usedBm25 } =
        await selectFocusedOrBalancedExcerpts(doc, topic, 7500);

      if (excerptsChunks.length === 0) {
        throw new Error(
          'This PDF does not contain extractable text to generate a quiz from.',
        );
      }

      const excerpts = formatChunksForPrompt(excerptsChunks);
      const matchedPages = getMatchedPageNumbers(excerptsChunks);
      const allowedPageSet = new Set(matchedPages);

      const systemPrompt = [
        `You are EduNova AI generating exactly ${options.questionCount} multiple-choice quiz questions grounded strictly in "${doc.fileName}".`,
        `Every question, option, correct answer, explanation, and sourcePage MUST come strictly from the provided PDF excerpts (valid pages: [${matchedPages.join(', ')}]). Never invent page numbers.`,
        getLanguageInstruction(options.language),
        'Return ONLY valid JSON matching this exact shape (no extra prose):',
        '{ "questions": [ { "question": "...", "options": ["...", "...", "...", "..."], "correctIndex": 0, "explanation": "...", "sourcePage": 1 } ] }',
      ].join('\n');

      const result = await engine.generateWithSystemPrompt({
        message: `Generate ${options.questionCount} MCQs from these PDF excerpts:\n\n${excerpts}`,
        systemPrompt,
        provider: options.provider,
        taskType: 'quiz',
        mode: 'Exam Prep',
        language: options.language,
        routingMessage: 'generate quiz mcq questions',
      });

      const questions = parseQuizQuestionsJson(
        result.reply,
        allowedPageSet,
        doc.pageCount,
      );

      return {
        questions,
        providerUsed: result.providerUsed,
        primaryProvider: result.primaryProvider,
        fallbackUsed: result.fallbackUsed,
        routingReason: usedBm25
          ? `${result.routingReason} (Focused via NeuroCore BM25 retrieval.)`
          : result.routingReason,
        model: result.model,
        matchedPages,
        retrievedChunkIds: excerptsChunks.map((c) => c.id),
      };
    },
  };
}

export type PdfAiService = ReturnType<typeof createPdfAiService>;
