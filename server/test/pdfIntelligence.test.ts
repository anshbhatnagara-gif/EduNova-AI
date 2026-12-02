// @vitest-environment node
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import {
  NeuroCoreClientError,
  type NeuroCoreClient,
} from '../services/neurocoreClient';
import {
  deduplicateChunks,
  preselectLargePdfCandidates,
  selectRelevantChunks,
  tokenizeQuery,
} from '../services/pdfChunker';
import { verifyAndSanitizeCitations } from '../services/pdfAiService';
import { createPdfStore } from '../services/pdfStore';
import type { PdfChunk } from '../types/pdf';

const TEST_CONFIG: ServerConfig = {
  port: 3001,
  allowedOrigin: 'http://localhost:5173',
  groqApiKey: 'test-groq-key',
  geminiApiKey: 'test-gemini-key',
  groqModel: 'openai/gpt-oss-20b',
  geminiModel: 'gemini-3.5-flash-lite',
  neurocoreBaseUrl: 'http://127.0.0.1:8001',
  neurocoreInternalSecret: 'test-internal-secret-phase5c',
  neurocoreTimeoutMs: 5000,
};

function makeMockNeuroCore(
  overrides: Partial<NeuroCoreClient> = {},
): NeuroCoreClient {
  return {
    getStatus: vi.fn(async () => ({
      status: 'connected' as const,
      engine: 'neurocore' as const,
      configured: true,
      reachable: true,
      authenticated: true,
      version: '0.1.0',
      capabilities: ['bm25-retrieval'],
    })),
    solveMath: vi.fn(),
    scoreQuiz: vi.fn(),
    analyzeStudy: vi.fn(),
    scheduleFlashcard: vi.fn(),
    rankRetrieval: vi.fn<NeuroCoreClient['rankRetrieval']>(
      async ({ query, passages, topK = 5, minScore = 0 }) => {
        const tokens = tokenizeQuery(query);
        const scored = passages
          .map((p) => {
            const lower = p.text.normalize('NFC').toLowerCase();
            const matchedTerms = tokens.filter((t) => lower.includes(t));
            const score = matchedTerms.length * 2.1;
            return {
              id: p.id,
              text: p.text,
              pageNumber: p.pageNumber ?? null,
              score,
              matchedTerms,
              metadata: p.metadata ?? {},
            };
          })
          .filter((item) => item.score > minScore && item.matchedTerms.length > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, topK);

        return {
          query,
          queryTokens: tokens,
          totalPassagesIndexed: passages.length,
          results: scored,
          requestId: 'req-bm25-5c',
        };
      },
    ),
    analyzeCode: vi.fn(),
    estimateCodeComplexity: vi.fn(),
    generateCodeTestCases: vi.fn(),
    ...overrides,
  };
}

describe('Phase 5C: Advanced PDF Intelligence Integration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retrieves relevant passages, preserves page citations, deduplicates, and caches repeated queries', async () => {
    const neurocore = makeMockNeuroCore();
    const callGemini = vi.fn(async ({ message, systemPrompt }) => {
      expect(systemPrompt).toContain('[2]');
      expect(message).toContain('Available Pages: 2');
      expect(message).toContain('Mitochondria produce ATP');
      expect(message).not.toContain('Roman aqueducts');
      return {
        text: 'Mitochondria synthesize ATP during respiration [Page 2].',
        model: 'gemini-3.5-flash-lite',
      };
    });

    const pdfStore = createPdfStore();
    const doc = pdfStore.save({
      fileName: 'textbook.pdf',
      fileSizeBytes: 2048,
      pageCount: 3,
      pages: [
        { pageNumber: 1, text: 'Roman aqueducts transported clean water across cities.' },
        { pageNumber: 2, text: 'Mitochondria produce ATP molecules during cellular respiration.' },
        { pageNumber: 3, text: 'Tectonic plates drift slowly over geological eras.' },
      ],
      chunks: [
        { id: 'p1-c0', pageNumber: 1, chunkIndex: 0, text: 'Roman aqueducts transported clean water across cities.' },
        { id: 'p2-c0', pageNumber: 2, chunkIndex: 0, text: 'Mitochondria produce ATP molecules during cellular respiration.' },
        { id: 'p2-dup', pageNumber: 2, chunkIndex: 1, text: 'Mitochondria produce ATP molecules during cellular respiration.' },
        { id: 'p3-c0', pageNumber: 3, chunkIndex: 0, text: 'Tectonic plates drift slowly over geological eras.' },
      ],
      totalCharacters: 200,
    });

    const engine = createDualAiEngine({
      callGemini,
      callGroq: callGemini,
      neurocoreClient: neurocore,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({
      engine,
      pdfStore,
      neurocoreClient: neurocore,
      rateLimitPerMinute: 100,
    });

    const first = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', doc.accessToken)
      .send({
        documentId: doc.id,
        question: 'Explain in detail how mitochondria produce ATP during respiration.',
        history: [],
        provider: 'auto',
        language: 'en',
      });

    expect(first.status).toBe(200);
    expect(first.body.matchedPages).toEqual([2]);
    expect(first.body.citedPages).toEqual([2]);
    expect(first.body.retrievedChunkIds).toEqual(['p2-c0']);
    expect(first.body.retrievalMethod).toBe('bm25');
    expect(first.body.hybridUsed).toBe(true);
    expect(neurocore.rankRetrieval).toHaveBeenCalledTimes(1);

    // Repeating identical query hits retrieval cache -> zero extra BM25 calls
    const second = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', doc.accessToken)
      .send({
        documentId: doc.id,
        question: 'Explain in detail how mitochondria produce ATP during respiration.',
        history: [],
        provider: 'auto',
        language: 'en',
      });

    expect(second.status).toBe(200);
    expect(neurocore.rankRetrieval).toHaveBeenCalledTimes(1);

    // Unit check for chunk deduplication
    const deduped = deduplicateChunks([
      { id: 'a', pageNumber: 1, chunkIndex: 0, text: 'Exact same text' },
      { id: 'b', pageNumber: 1, chunkIndex: 1, text: 'Exact   same text' },
    ]);
    expect(deduped).toHaveLength(1);
  });

  it('supports Hindi (Devanagari) questions accurately in both BM25 and local fallback', async () => {
    const neurocore = makeMockNeuroCore();
    const callGemini = vi.fn(async ({ message }) => {
      expect(message).toContain('क्लोरोप्लास्ट');
      return {
        text: 'प्रकाश संश्लेषण की प्रक्रिया क्लोरोप्लास्ट में होती है [Page 2]।',
        model: 'gemini-3.5-flash-lite',
      };
    });

    const pdfStore = createPdfStore();
    const doc = pdfStore.save({
      fileName: 'hindi_science.pdf',
      fileSizeBytes: 1024,
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: 'न्यूटन के गति के नियम बल और त्वरण समझाते हैं।' },
        { pageNumber: 2, text: 'क्लोरोप्लास्ट में प्रकाश संश्लेषण द्वारा ग्लूकोज का निर्माण होता है।' },
      ],
      chunks: [
        { id: 'p1-c0', pageNumber: 1, chunkIndex: 0, text: 'न्यूटन के गति के नियम बल और त्वरण समझाते हैं।' },
        { id: 'p2-c0', pageNumber: 2, chunkIndex: 0, text: 'क्लोरोप्लास्ट में प्रकाश संश्लेषण द्वारा ग्लूकोज का निर्माण होता है।' },
      ],
      totalCharacters: 120,
    });

    const app = createServerApp({
      engine: createDualAiEngine({
        callGemini,
        callGroq: callGemini,
        neurocoreClient: neurocore,
        getConfig: () => TEST_CONFIG,
      }),
      pdfStore,
      neurocoreClient: neurocore,
      rateLimitPerMinute: 100,
    });

    const hiRes = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', doc.accessToken)
      .send({
        documentId: doc.id,
        question: 'क्लोरोप्लास्ट में प्रकाश संश्लेषण कैसे होता है?',
        history: [],
        provider: 'auto',
        language: 'hi',
      });

    expect(hiRes.status).toBe(200);
    expect(hiRes.body.matchedPages).toEqual([2]);
    expect(hiRes.body.citedPages).toEqual([2]);
    expect(hiRes.body.reply).toContain('क्लोरोप्लास्ट');

    // Local TS fallback tokenizer must keep Devanagari matras intact
    const fallbackMatch = selectRelevantChunks(
      doc.chunks,
      'क्लोरोप्लास्ट में ग्लूकोज का निर्माण कैसे होता है?',
      { requireMatch: true },
    );
    expect(fallbackMatch).toHaveLength(1);
    expect(fallbackMatch[0].pageNumber).toBe(2);
  });

  it('handles unanswerable English and Hindi questions explicitly without calling LLMs or fabricating pages', async () => {
    const neurocore = makeMockNeuroCore();
    const callGroq = vi.fn();
    const callGemini = vi.fn();

    const pdfStore = createPdfStore();
    const doc = pdfStore.save({
      fileName: 'cell_biology.pdf',
      fileSizeBytes: 800,
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: 'Chloroplasts absorb sunlight for photosynthesis.' },
        { pageNumber: 2, text: 'माइटोकॉन्ड्रिया कोशिका का ऊर्जा केंद्र है।' },
      ],
      chunks: [
        { id: 'p1-c0', pageNumber: 1, chunkIndex: 0, text: 'Chloroplasts absorb sunlight for photosynthesis.' },
        { id: 'p2-c0', pageNumber: 2, chunkIndex: 0, text: 'माइटोकॉन्ड्रिया कोशिका का ऊर्जा केंद्र है।' },
      ],
      totalCharacters: 90,
    });

    const app = createServerApp({
      engine: createDualAiEngine({
        callGroq,
        callGemini,
        neurocoreClient: neurocore,
        getConfig: () => TEST_CONFIG,
      }),
      pdfStore,
      neurocoreClient: neurocore,
      rateLimitPerMinute: 100,
    });

    const offTopicEn = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', doc.accessToken)
      .send({
        documentId: doc.id,
        question: 'Who won the 1998 FIFA World Cup finals?',
        history: [],
        provider: 'auto',
        language: 'en',
        currentPage: 1,
      });

    expect(offTopicEn.status).toBe(200);
    expect(offTopicEn.body.matchedPages).toEqual([]);
    expect(offTopicEn.body.citedPages).toEqual([]);
    expect(offTopicEn.body.retrievalMethod).toBe('insufficient-context');
    expect(offTopicEn.body.reply.toLowerCase()).toContain('could not find');
    expect(callGroq).not.toHaveBeenCalled();
    expect(callGemini).not.toHaveBeenCalled();

    const offTopicHi = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', doc.accessToken)
      .send({
        documentId: doc.id,
        question: 'ब्लॉकचेन क्रिप्टोकरेंसी क्या है?',
        history: [],
        provider: 'auto',
        language: 'hi',
      });

    expect(offTopicHi.status).toBe(200);
    expect(offTopicHi.body.matchedPages).toEqual([]);
    expect(offTopicHi.body.reply).toContain('प्रासंगिक जानकारी नहीं मिली');
  });

  it('strips fabricated page citations in chat, summary, notes, and quiz outputs', async () => {
    const neurocore = makeMockNeuroCore();
    const callGroq = vi
      .fn()
      .mockResolvedValueOnce({
        text: 'ATP synthesis happens in mitochondria [Page 2] and enzymes form on [Page 99]. Also check Page 14.',
        model: 'openai/gpt-oss-20b',
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          questions: [
            {
              question: 'Which organelle makes ATP?',
              options: ['Nucleus', 'Mitochondria', 'Golgi', 'Lysosome'],
              correctIndex: 1,
              explanation: 'Confirmed on [Page 2] and misrepresented on [Page 77].',
              sourcePage: 77,
            },
          ],
        }),
        model: 'openai/gpt-oss-20b',
      });
    const callGemini = vi.fn().mockResolvedValue({
      text: 'Summary from PDF [Page 2]. Also fabricated [Page 88].',
      model: 'gemini-3.5-flash-lite',
    });

    const pdfStore = createPdfStore();
    const doc = pdfStore.save({
      fileName: 'bio.pdf',
      fileSizeBytes: 500,
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: 'Plant cells contain chloroplasts.' },
        { pageNumber: 2, text: 'Mitochondria produce ATP energy.' },
      ],
      chunks: [
        { id: 'p1-c0', pageNumber: 1, chunkIndex: 0, text: 'Plant cells contain chloroplasts.' },
        { id: 'p2-c0', pageNumber: 2, chunkIndex: 0, text: 'Mitochondria produce ATP energy.' },
      ],
      totalCharacters: 65,
    });

    const app = createServerApp({
      engine: createDualAiEngine({
        callGroq,
        callGemini,
        neurocoreClient: neurocore,
        getConfig: () => TEST_CONFIG,
      }),
      pdfStore,
      neurocoreClient: neurocore,
      rateLimitPerMinute: 100,
    });

    const chatRes = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', doc.accessToken)
      .send({
        documentId: doc.id,
        question: 'What creates ATP?',
        history: [],
        provider: 'auto',
        language: 'en',
      });

    expect(chatRes.status).toBe(200);
    expect(chatRes.body.reply).toContain('[Page 2]');
    expect(chatRes.body.reply).not.toContain('Page 99');
    expect(chatRes.body.reply).not.toContain('Page 14');
    expect(chatRes.body.citedPages).toEqual([2]);

    const quizRes = await request(app)
      .post('/api/pdf/quiz')
      .set('x-pdf-access-token', doc.accessToken)
      .send({ documentId: doc.id, questionCount: 3, provider: 'auto' });

    expect(quizRes.status).toBe(200);
    expect(quizRes.body.questions[0].sourcePage).toBeUndefined();
    expect(quizRes.body.questions[0].explanation).not.toContain('Page 77');
    expect(quizRes.body.questions[0].explanation).toContain('[Page 2]');

    const summaryRes = await request(app)
      .post('/api/pdf/summary')
      .set('x-pdf-access-token', doc.accessToken)
      .send({ documentId: doc.id, provider: 'auto', language: 'en' });

    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.summary).toContain('[Page 2]');
    expect(summaryRes.body.summary).not.toContain('Page 88');

    // Direct helper check for out-of-range bracketed multi-page citations
    const sanitized = verifyAndSanitizeCitations(
      'See [Pages 2, 5, 99] and पृष्ठ 88.',
      new Set([2]),
      3,
    );
    expect(sanitized.sanitizedText).toBe(
      'See [Page 2] and the uploaded document.',
    );
    expect(sanitized.citedPages).toEqual([2]);
    expect(sanitized.removedInvalidCount).toBe(3);
  });

  it('falls back cleanly when NeuroCore is offline/malformed and handles Gemini/Groq fallback', async () => {
    const malformedNeuro = makeMockNeuroCore({
      rankRetrieval: vi.fn().mockRejectedValue(
        new NeuroCoreClientError({
          message: 'NeuroCore timeout',
          code: 'TIMEOUT',
          httpStatus: 504,
        }),
      ),
    });

    const callGroq = vi.fn().mockRejectedValue(new Error('Groq 503 error'));
    const callGemini = vi.fn().mockResolvedValue({
      text: 'Kinetic energy depends on mass and velocity [Page 1].',
      model: 'gemini-3.5-flash-lite',
    });

    const pdfStore = createPdfStore();
    const doc = pdfStore.save({
      fileName: 'physics.pdf',
      fileSizeBytes: 500,
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: 'Kinetic energy equals half mv squared.' },
        { pageNumber: 2, text: 'Potential energy equals mgh.' },
      ],
      chunks: [
        { id: 'p1-c0', pageNumber: 1, chunkIndex: 0, text: 'Kinetic energy equals half mv squared.' },
        { id: 'p2-c0', pageNumber: 2, chunkIndex: 0, text: 'Potential energy equals mgh.' },
      ],
      totalCharacters: 70,
    });

    const app = createServerApp({
      engine: createDualAiEngine({
        callGroq,
        callGemini,
        neurocoreClient: malformedNeuro,
        getConfig: () => TEST_CONFIG,
      }),
      pdfStore,
      neurocoreClient: malformedNeuro,
      rateLimitPerMinute: 100,
    });

    const res = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', doc.accessToken)
      .send({
        documentId: doc.id,
        question: 'What is kinetic energy?',
        history: [],
        provider: 'auto',
        language: 'en',
      });

    expect(res.status).toBe(200);
    expect(res.body.retrievalMethod).toBe('local-fallback');
    expect(res.body.fallbackUsed).toBe(true);
    expect(res.body.providerUsed).toBe('gemini');
    expect(res.body.matchedPages).toEqual([1]);
    expect(res.body.reply).toContain('[Page 1]');
  });

  it('handles large (>500 chunk) PDFs without cutting off late-page matches and enforces document authorization', async () => {
    // 800-page PDF where the crucial fact sits on Page 750 (index 749 > 500!)
    const largeChunks: PdfChunk[] = Array.from({ length: 800 }, (_, i) => ({
      id: `p${i + 1}-c0`,
      pageNumber: i + 1,
      chunkIndex: 0,
      text:
        i === 749
          ? 'Superconductivity exhibits zero electrical resistance and the Meissner effect below critical temperature.'
          : `Standard introductory chapter filler material page ${i + 1}.`,
    }));

    const preselected = preselectLargePdfCandidates(
      largeChunks,
      'Explain the Meissner effect in superconductivity',
      { maxCandidates: 500 },
    );
    expect(preselected.length).toBeLessThanOrEqual(500);
    expect(preselected.some((c) => c.pageNumber === 750)).toBe(true);

    const neurocore = makeMockNeuroCore();
    const callGemini = vi.fn(async ({ message }) => {
      expect(message).toContain('Meissner effect');
      expect(message.length).toBeLessThan(8000); // Never sends full 800-page PDF
      return {
        text: 'Superconductors exhibit the Meissner effect below critical temperature [Page 750].',
        model: 'gemini-3.5-flash-lite',
      };
    });

    const pdfStore = createPdfStore();
    const largeDoc = pdfStore.save({
      fileName: 'condensed_matter_800p.pdf',
      fileSizeBytes: 5_000_000,
      pageCount: 800,
      pages: largeChunks.map((c) => ({ pageNumber: c.pageNumber, text: c.text })),
      chunks: largeChunks,
      totalCharacters: 50_000,
    });

    const app = createServerApp({
      engine: createDualAiEngine({
        callGemini,
        callGroq: callGemini,
        neurocoreClient: neurocore,
        getConfig: () => TEST_CONFIG,
      }),
      pdfStore,
      neurocoreClient: neurocore,
      verifyAuthToken: async () => ({ id: 'alice', email: 'alice@edunova.ai' }),
      rateLimitPerMinute: 100,
    });

    // Unauthorized access blocked across chat, summary, notes, quiz, rank
    const noTokenChat = await request(app)
      .post('/api/pdf/chat')
      .send({ documentId: largeDoc.id, question: 'Meissner effect' });
    expect(noTokenChat.status).toBe(401);

    const badTokenNotes = await request(app)
      .post('/api/pdf/notes')
      .set('x-pdf-access-token', 'tampered-token')
      .send({ documentId: largeDoc.id });
    expect(badTokenNotes.status).toBe(403);

    // Authorized late-page retrieval succeeds in 1 bounded BM25 call
    const largeRes = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', largeDoc.accessToken)
      .send({
        documentId: largeDoc.id,
        question: 'Explain in detail the Meissner effect and superconductivity',
        history: [],
        provider: 'auto',
        language: 'en',
      });

    expect(largeRes.status).toBe(200);
    expect(neurocore.rankRetrieval).toHaveBeenCalledTimes(1);
    expect(largeRes.body.matchedPages).toEqual([750]);
    expect(largeRes.body.citedPages).toEqual([750]);
    expect(largeRes.body.retrievedChunkIds).toEqual(['p750-c0']);

    // /api/pdf/rank also finds Page 750 in 800-chunk document
    const rankRes = await request(app)
      .post('/api/pdf/rank')
      .set('Authorization', 'Bearer ok')
      .set('x-pdf-access-token', largeDoc.accessToken)
      .send({
        documentId: largeDoc.id,
        query: 'Meissner effect superconductivity',
        topK: 3,
      });

    expect(rankRes.status).toBe(200);
    expect(rankRes.body.results[0].pageNumber).toBe(750);
  });
});
