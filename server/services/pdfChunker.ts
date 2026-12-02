import type { PdfChunk, PdfPageContent } from '../types/pdf';

const STOPWORDS = new Set([
  // English stopwords
  'the',
  'is',
  'are',
  'was',
  'were',
  'am',
  'be',
  'been',
  'being',
  'a',
  'an',
  'and',
  'or',
  'of',
  'to',
  'in',
  'on',
  'for',
  'with',
  'from',
  'about',
  'what',
  'which',
  'who',
  'whom',
  'how',
  'why',
  'when',
  'where',
  'this',
  'that',
  'these',
  'those',
  'it',
  'its',
  'as',
  'by',
  'at',
  'does',
  'do',
  'did',
  'can',
  'could',
  'would',
  'should',
  'explain',
  'describe',
  'please',
  'tell',
  'pdf',
  'document',
  'page',
  'pages',
  'via',
  'using',
  'use',
  'used',
  'has',
  'have',
  'had',
  'but',
  'not',
  'more',
  'very',
  'into',
  'than',
  'then',
  'also',
  'only',
  'their',
  'there',
  // Hindi stopwords
  'क्या',
  'कौन',
  'कब',
  'कहाँ',
  'कहा',
  'कैसे',
  'क्यों',
  'किसे',
  'किस',
  'किसने',
  'है',
  'हैं',
  'था',
  'थे',
  'थी',
  'थीं',
  'हूं',
  'हूँ',
  'होता',
  'होती',
  'होते',
  'होगा',
  'होंगे',
  'का',
  'की',
  'के',
  'को',
  'से',
  'में',
  'पर',
  'और',
  'या',
  'यह',
  'वह',
  'ये',
  'वे',
  'इस',
  'उस',
  'एक',
  'ने',
  'ही',
  'भी',
  'तो',
  'कर',
  'करता',
  'करती',
  'करते',
  'करना',
  'होना',
  'जाता',
  'जाती',
  'लिए',
  'बारे',
  'बताएं',
  'बताएँ',
  'बताओ',
  'समझाएं',
  'समझाएँ',
  'लिखें',
  'दें',
  'दिया',
  'गया',
]);

export function chunkPdfPages(
  pages: PdfPageContent[],
  chunkSize = 1200,
  overlap = 150,
): PdfChunk[] {
  const chunks: PdfChunk[] = [];
  const step = Math.max(200, chunkSize - overlap);

  for (const page of pages) {
    const text = page.text.normalize('NFC').trim();
    if (!text) continue;

    if (text.length <= chunkSize) {
      chunks.push({
        id: `p${page.pageNumber}-c0`,
        pageNumber: page.pageNumber,
        chunkIndex: 0,
        text,
      });
      continue;
    }

    let offset = 0;
    let idx = 0;
    while (offset < text.length) {
      let endIdx = Math.min(text.length, offset + chunkSize);
      if (endIdx < text.length) {
        const minSnap = offset + Math.floor(chunkSize * 0.75);
        const lastSpace = text.lastIndexOf(' ', endIdx);
        if (lastSpace > minSnap) {
          endIdx = lastSpace;
        }
      }

      const slice = text.slice(offset, endIdx).trim();
      if (slice.length > 0) {
        chunks.push({
          id: `p${page.pageNumber}-c${idx}`,
          pageNumber: page.pageNumber,
          chunkIndex: idx,
          text: slice,
        });
      }
      if (endIdx >= text.length) break;
      offset = Math.max(offset + step, endIdx - overlap);
      idx += 1;
    }
  }

  return chunks;
}

/**
 * Unicode-aware tokenizer preserving Devanagari combining marks (\p{M}) and digits.
 */
export function tokenizeQuery(query: string): string[] {
  const matches =
    query
      .normalize('NFC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}_]+/gu) ?? [];
  return Array.from(
    new Set(
      matches.filter(
        (token) =>
          (token.length >= 2 || /^\d+$/.test(token)) && !STOPWORDS.has(token),
      ),
    ),
  );
}

/**
 * Deduplicate chunks by id and normalized text while keeping chronological document order.
 */
export function deduplicateChunks(
  chunks: PdfChunk[],
  sortChronologically = true,
): PdfChunk[] {
  const seenIds = new Set<string>();
  const seenText = new Set<string>();
  const unique: PdfChunk[] = [];

  for (const chunk of chunks) {
    if (seenIds.has(chunk.id)) continue;
    const normText = chunk.text
      .normalize('NFC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
    if (!normText || seenText.has(normText)) continue;
    seenIds.add(chunk.id);
    seenText.add(normText);
    unique.push(chunk);
  }

  if (sortChronologically) {
    return unique.sort(
      (a, b) => a.pageNumber - b.pageNumber || a.chunkIndex - b.chunkIndex,
    );
  }
  return unique;
}

function scoreChunkLexically(
  chunk: PdfChunk,
  tokens: string[],
  normalizedQuery: string,
  currentPage?: number,
): { lexicalScore: number; totalScore: number } {
  const lower = chunk.text.normalize('NFC').toLowerCase();
  let lexicalScore = 0;

  const corePhrase = tokens.join(' ');
  if (
    (normalizedQuery.length >= 4 && lower.includes(normalizedQuery)) ||
    (tokens.length >= 2 && lower.includes(corePhrase))
  ) {
    lexicalScore += 12;
  }

  let matchedTokenCount = 0;
  for (const token of tokens) {
    if (lower.includes(token)) {
      matchedTokenCount += 1;
      lexicalScore += 3;
      const occurrences = lower.split(token).length - 1;
      lexicalScore += Math.min(occurrences - 1, 3);
    }
  }

  if (tokens.length >= 2 && matchedTokenCount === tokens.length) {
    lexicalScore += 6;
  }

  let totalScore = lexicalScore;
  // Apply current-page boost strictly as a tie-breaker when there is an actual query match
  if (lexicalScore > 0 && currentPage !== undefined) {
    const distance = Math.abs(chunk.pageNumber - currentPage);
    if (distance === 0) totalScore += 2.5;
    else if (distance === 1) totalScore += 1;
  }

  return { lexicalScore, totalScore };
}

/**
 * Reduces massive (>500 chunk) PDFs down to top relevant candidates for single-call BM25 ranking
 * without dropping late-page matches.
 */
export function preselectLargePdfCandidates(
  chunks: PdfChunk[],
  query: string,
  options: { currentPage?: number; maxCandidates?: number } = {},
): PdfChunk[] {
  const maxCandidates = options.maxCandidates ?? 500;
  if (chunks.length <= maxCandidates) {
    return chunks;
  }

  const tokens = tokenizeQuery(query);
  const normalizedQuery = query.normalize('NFC').trim().toLowerCase();

  const scored = chunks.map((chunk, index) => {
    const { lexicalScore, totalScore } = scoreChunkLexically(
      chunk,
      tokens,
      normalizedQuery,
      options.currentPage,
    );
    return { chunk, index, lexicalScore, totalScore };
  });

  const matchingPool = scored
    .filter((item) => item.lexicalScore > 0)
    .sort((a, b) => b.totalScore - a.totalScore || a.index - b.index)
    .slice(0, Math.max(50, maxCandidates - 50));

  const pickedMap = new Map<string, PdfChunk>();
  for (const item of matchingPool) {
    pickedMap.set(item.chunk.id, item.chunk);
  }

  if (options.currentPage !== undefined) {
    for (const chunk of chunks) {
      if (pickedMap.size >= maxCandidates) break;
      if (Math.abs(chunk.pageNumber - options.currentPage) <= 1) {
        pickedMap.set(chunk.id, chunk);
      }
    }
  }

  if (pickedMap.size < maxCandidates) {
    const remainingSlots = maxCandidates - pickedMap.size;
    const backfillIndices = selectEvenlySpacedIndices(chunks.length, remainingSlots);
    for (const idx of backfillIndices) {
      const c = chunks[idx];
      if (!pickedMap.has(c.id)) {
        pickedMap.set(c.id, c);
      }
      if (pickedMap.size >= maxCandidates) break;
    }
  }

  return Array.from(pickedMap.values()).sort(
    (a, b) => a.pageNumber - b.pageNumber || a.chunkIndex - b.chunkIndex,
  );
}

export function selectRelevantChunks(
  chunks: PdfChunk[],
  query: string,
  options: {
    currentPage?: number;
    maxChunks?: number;
    maxChars?: number;
    requireMatch?: boolean;
    minScore?: number;
  } = {},
): PdfChunk[] {
  const maxChunks = options.maxChunks ?? 5;
  const maxChars = options.maxChars ?? 6000;
  const minScore = options.minScore ?? 0;

  if (chunks.length === 0) return [];

  const tokens = tokenizeQuery(query);
  if (tokens.length === 0 && options.requireMatch) {
    return [];
  }

  const normalizedQuery = query.normalize('NFC').trim().toLowerCase();

  const scored = chunks.map((chunk, index) => {
    const { lexicalScore, totalScore } = scoreChunkLexically(
      chunk,
      tokens,
      normalizedQuery,
      options.currentPage,
    );
    return { chunk, lexicalScore, score: totalScore, index };
  });

  const initialMatches = scored.filter(
    (item) => item.lexicalScore > 0 && item.score >= minScore,
  );
  const topScore = initialMatches.reduce(
    (best, item) => Math.max(best, item.score),
    0,
  );
  const effectiveThreshold = Math.max(minScore, topScore * 0.25);
  const matching = initialMatches.filter(
    (item) => item.score >= effectiveThreshold,
  );

  if (matching.length === 0 && options.requireMatch) {
    return [];
  }

  const ordered =
    matching.length > 0
      ? matching.sort((a, b) => b.score - a.score || a.index - b.index)
      : selectEvenlySpacedIndices(chunks.length, maxChunks).map((idx) => ({
          chunk: chunks[idx],
          lexicalScore: 0,
          score: 0,
          index: idx,
        }));

  const selected: PdfChunk[] = [];
  let charBudget = 0;

  for (const item of ordered) {
    if (selected.length >= maxChunks) break;
    if (charBudget + item.chunk.text.length > maxChars && selected.length > 0) {
      continue;
    }
    selected.push(item.chunk);
    charBudget += item.chunk.text.length;
  }

  return deduplicateChunks(selected, true);
}

function selectEvenlySpacedIndices(length: number, count: number): number[] {
  if (length <= count) {
    return Array.from({ length }, (_, idx) => idx);
  }
  const indices = new Set<number>();
  for (let i = 0; i < count; i += 1) {
    const mapped = Math.round((i * (length - 1)) / Math.max(1, count - 1));
    indices.add(mapped);
  }
  return Array.from(indices);
}

export function selectBalancedExcerpts(
  chunks: PdfChunk[],
  focusTopic?: string,
  maxChars = 8500,
): PdfChunk[] {
  if (chunks.length === 0) return [];

  if (focusTopic && focusTopic.trim().length > 0) {
    return selectRelevantChunks(chunks, focusTopic, {
      maxChunks: 7,
      maxChars,
    });
  }

  const targetCount = Math.min(8, chunks.length);
  const candidateIndices = selectEvenlySpacedIndices(chunks.length, targetCount);

  const selected: PdfChunk[] = [];
  let charBudget = 0;

  for (const idx of candidateIndices) {
    const chunk = chunks[idx];
    if (charBudget + chunk.text.length > maxChars && selected.length > 0) {
      break;
    }
    selected.push(chunk);
    charBudget += chunk.text.length;
  }

  return selected;
}

export function formatChunksForPrompt(chunks: PdfChunk[]): string {
  return chunks
    .map((chunk) => `[Page ${chunk.pageNumber} | Chunk ${chunk.id}]\n${chunk.text}`)
    .join('\n\n---\n\n');
}
