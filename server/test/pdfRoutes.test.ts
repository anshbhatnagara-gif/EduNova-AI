// @vitest-environment node
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import {
  chunkPdfPages,
  selectBalancedExcerpts,
  selectRelevantChunks,
} from '../services/pdfChunker';
import { extractPdfPages } from '../services/pdfExtractor';

const TEST_CONFIG: ServerConfig = {
  port: 3001,
  allowedOrigin: 'http://localhost:5173',
  groqApiKey: 'test-groq-key',
  geminiApiKey: 'test-gemini-key',
  groqModel: 'openai/gpt-oss-20b',
  geminiModel: 'gemini-3.5-flash-lite',
};

function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Generates a real, spec-valid multi-page PDF binary buffer with cross-reference table.
 */
function buildRealPdfBuffer(pageTexts: string[]): Buffer {
  const objects: string[] = [];

  // 1: Catalog, 2: Pages, 3: Font
  const pageObjectIds = pageTexts.map((_, i) => 4 + i * 2);
  objects[1] = `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`;
  objects[2] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds
    .map((id) => `${id} 0 R`)
    .join(' ')}] /Count ${pageTexts.length} >>\nendobj\n`;
  objects[3] = `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n`;

  pageTexts.forEach((text, i) => {
    const pageObjId = 4 + i * 2;
    const contentObjId = pageObjId + 1;
    const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n(${escapePdfLiteral(text)}) Tj\nET\n`;

    objects[pageObjId] =
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`;
    objects[contentObjId] =
      `${contentObjId} 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}endstream\nendobj\n`;
  });

  let output = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(output, 'utf8');
    output += objects[id];
  }

  const xrefOffset = Buffer.byteLength(output, 'utf8');
  output += `xref\n0 ${objects.length}\n`;
  output += '0000000000 65535 f \n';
  for (let id = 1; id < objects.length; id += 1) {
    output += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  output += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(output, 'utf8');
}

describe('EduNova AI PDF Extraction, Security & Grounded AI Endpoints', () => {
  it('extracts real page-by-page text and page count from a binary PDF using pdfjs-dist', async () => {
    const pdfBuffer = buildRealPdfBuffer([
      'Chapter 1 Photosynthesis converts light energy into glucose in chloroplasts.',
      'Chapter 2 Cellular respiration produces ATP energy inside mitochondria.',
    ]);

    const extracted = await extractPdfPages(pdfBuffer);
    expect(extracted.pageCount).toBe(2);
    expect(extracted.pages[0].pageNumber).toBe(1);
    expect(extracted.pages[0].text).toContain('Photosynthesis');
    expect(extracted.pages[1].pageNumber).toBe(2);
    expect(extracted.pages[1].text).toContain('mitochondria');
  });

  it('bounds large documents via chunk selection and never sends entire 100-page PDFs unnecessarily', () => {
    const manyPages = Array.from({ length: 80 }, (_, idx) => ({
      pageNumber: idx + 1,
      text:
        idx === 42
          ? 'Quantum entanglement describes correlated states across particles.'
          : `General textbook filler content for page ${idx + 1}. `.repeat(20),
    }));

    const chunks = chunkPdfPages(manyPages);
    const relevant = selectRelevantChunks(chunks, 'What is quantum entanglement?', {
      maxChunks: 4,
      maxChars: 3500,
    });

    expect(relevant.some((c) => c.pageNumber === 43)).toBe(true);
    const totalRelevantChars = relevant.reduce((sum, c) => sum + c.text.length, 0);
    expect(totalRelevantChars).toBeLessThanOrEqual(3500);

    const balanced = selectBalancedExcerpts(chunks, undefined, 5000);
    const totalBalancedChars = balanced.reduce((sum, c) => sum + c.text.length, 0);
    expect(totalBalancedChars).toBeLessThanOrEqual(5000);
  });

  it('validates uploaded PDF files, protects documents with access tokens, and grounds AI answers with fallback', async () => {
    const callGroq = vi.fn().mockResolvedValue({
      text: 'ATP is produced in mitochondria according to [Page 2].',
      model: 'openai/gpt-oss-20b',
    });
    const callGemini = vi.fn().mockResolvedValue({
      text: '## Chapter & Section Summaries\n- Photosynthesis [Page 1]\n- Respiration [Page 2]',
      model: 'gemini-3.5-flash-lite',
    });

    const engine = createDualAiEngine({
      callGroq,
      callGemini,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({ engine });

    // Reject spoofed file lacking %PDF- header
    const invalidRes = await request(app)
      .post('/api/pdf/upload')
      .attach('file', Buffer.from('not a real pdf binary'), 'fake.pdf');
    expect(invalidRes.status).toBe(400);

    // Reject non-PDF extension/mime
    const txtRes = await request(app)
      .post('/api/pdf/upload')
      .attach('file', Buffer.from('plain text'), 'notes.txt');
    expect(txtRes.status).toBe(400);

    // Upload real 2-page PDF
    const realPdf = buildRealPdfBuffer([
      'Chapter 1 Photosynthesis occurs in chloroplasts and produces glucose.',
      'Chapter 2 Cellular respiration creates ATP in mitochondria.',
    ]);

    const uploadRes = await request(app)
      .post('/api/pdf/upload')
      .attach('file', realPdf, 'biology.pdf');

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.fileName).toBe('biology.pdf');
    expect(uploadRes.body.pageCount).toBe(2);
    expect(uploadRes.body.accessToken).toBeTruthy();

    const { documentId, accessToken } = uploadRes.body;

    // Missing or wrong access token is blocked
    const noTokenRes = await request(app)
      .post('/api/pdf/chat')
      .send({ documentId, question: 'What happens in mitochondria?' });
    expect(noTokenRes.status).toBe(401);

    const wrongTokenRes = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', 'wrong-token')
      .send({ documentId, question: 'What happens in mitochondria?' });
    expect(wrongTokenRes.status).toBe(403);

    // Quick question routes to Groq primary with actual PDF excerpt context
    const quickChatRes = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', accessToken)
      .send({
        documentId,
        question: 'What is produced in mitochondria?',
        provider: 'auto',
        language: 'en',
      });

    expect(quickChatRes.status).toBe(200);
    expect(quickChatRes.body.providerUsed).toBe('groq');
    expect(quickChatRes.body.matchedPages).toContain(2);
    expect(callGroq).toHaveBeenCalledTimes(1);
    expect(callGroq.mock.calls[0][0].message).toContain('mitochondria');
    expect(callGroq.mock.calls[0][0].systemPrompt).toContain(
      'Answer ONLY using the PDF excerpts',
    );

    // Deep summary uses Gemini primary
    const summaryRes = await request(app)
      .post('/api/pdf/summary')
      .set('x-pdf-access-token', accessToken)
      .send({ documentId, provider: 'auto', language: 'en' });

    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.providerUsed).toBe('gemini');
    expect(summaryRes.body.summary).toContain('Chapter & Section Summaries');

    // Notes in Hindi
    callGemini.mockResolvedValueOnce({
      text: '## अध्ययन नोट्स\n- प्रकाश संश्लेषण [Page 1]',
      model: 'gemini-3.5-flash-lite',
    });
    const notesRes = await request(app)
      .post('/api/pdf/notes')
      .set('x-pdf-access-token', accessToken)
      .send({ documentId, language: 'hi', provider: 'auto' });

    expect(notesRes.status).toBe(200);
    expect(notesRes.body.notes).toContain('अध्ययन नोट्स');

    // Quiz generation + automatic fallback from Groq to Gemini
    callGroq.mockRejectedValueOnce(new Error('Groq rate limit'));
    callGemini.mockResolvedValueOnce({
      text: JSON.stringify({
        questions: [
          {
            question: 'Where does cellular respiration create ATP?',
            options: ['Nucleus', 'Mitochondria', 'Ribosome', 'Golgi'],
            correctIndex: 1,
            explanation: 'Page 2 states ATP is created in mitochondria.',
            sourcePage: 2,
          },
        ],
      }),
      model: 'gemini-3.5-flash-lite',
    });

    const quizRes = await request(app)
      .post('/api/pdf/quiz')
      .set('x-pdf-access-token', accessToken)
      .send({ documentId, questionCount: 3, provider: 'auto' });

    expect(quizRes.status).toBe(200);
    expect(quizRes.body.fallbackUsed).toBe(true);
    expect(quizRes.body.providerUsed).toBe('gemini');
    expect(quizRes.body.questions).toHaveLength(1);
    expect(quizRes.body.questions[0].correctIndex).toBe(1);
  });
});
