// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import { createSavedNotesStore } from '../services/notesStore';
import { extractPdfPages } from '../services/pdfExtractor';
import {
  NOTE_OUTPUT_STYLES,
  type NoteDetailLevel,
  type NoteLanguage,
} from '../types/notes';
import { buildNotesPdfDocument } from '../../src/utils/notesPdfExport';

const TEST_CONFIG: ServerConfig = {
  port: 3001,
  allowedOrigin: 'http://localhost:5173',
  groqApiKey: 'test-groq-key',
  geminiApiKey: 'test-gemini-key',
  groqModel: 'openai/gpt-oss-20b',
  geminiModel: 'gemini-3.5-flash-lite',
};

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edunova-notes-test-'));

afterAll(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

describe('EduNova AI Notes Backend Routes, AI Routing, Auth Isolation & PDF Export', () => {
  it('supports all four output styles, English & Hindi languages, short & detailed modes, and source grounding', async () => {
    const geminiMock = vi.fn(async ({ systemPrompt, message }) => ({
      text: `# Generated Notes\n\nPrompt Check: ${systemPrompt.includes('SOURCE GROUNDING') ? 'GROUNDED' : 'GENERAL'}\n\n- Input: ${message.slice(0, 60)}`,
      model: 'gemini-3.5-flash-lite',
    }));
    const groqMock = vi.fn(async ({ systemPrompt, message }) => ({
      text: `# Quick Brief\n\n- Brief: ${message.slice(0, 50)}\n- StyleCheck: ${systemPrompt.includes('QUICK REVISION BRIEF') ? 'QUICK' : 'OUTLINE'}`,
      model: 'openai/gpt-oss-20b',
    }));

    const engine = createDualAiEngine({
      callGroq: groqMock,
      callGemini: geminiMock,
      getConfig: () => TEST_CONFIG,
    });

    const store = createSavedNotesStore({
      storageFilePath: path.join(tempDir, 'styles-notes.json'),
      enableSupabaseSync: false,
    });

    const app = createServerApp({
      engine,
      notesStore: store,
      rateLimitPerMinute: 100,
    });

    for (const style of NOTE_OUTPUT_STYLES) {
      const language: NoteLanguage =
        style === 'Cornell Notes' ? 'hi' : 'en';
      const detailLevel: NoteDetailLevel =
        style === 'Quick Revision Brief' ? 'short' : 'detailed';

      const res = await request(app).post('/api/notes/generate').send({
        topic: 'Thermodynamics Laws',
        sourceMaterial:
          style === 'Formula Sheet' ? 'First law: dU = dQ - dW' : '',
        style,
        language,
        detailLevel,
        provider: 'auto',
      });

      expect(res.status).toBe(200);
      expect(res.body.style).toBe(style);
      expect(res.body.language).toBe(language);
      expect(res.body.detailLevel).toBe(detailLevel);
      expect(res.body.notes).toBeTruthy();

      if (style === 'Quick Revision Brief') {
        expect(res.body.providerUsed).toBe('groq');
      } else {
        expect(res.body.providerUsed).toBe('gemini');
      }
    }

    // Check style-specific prompt instructions were sent to AI providers
    expect(
      geminiMock.mock.calls.some(([args]) =>
        args.systemPrompt.includes('FORMAT REQUIREMENT — CORNELL NOTES'),
      ),
    ).toBe(true);
    expect(
      geminiMock.mock.calls.some(
        ([args]) =>
          args.systemPrompt.includes('FORMAT REQUIREMENT — FORMULA SHEET') &&
          args.systemPrompt.includes('SOURCE GROUNDING RULES (STRICT)'),
      ),
    ).toBe(true);
    expect(
      geminiMock.mock.calls.some(([args]) =>
        args.systemPrompt.includes('LANGUAGE REQUIREMENT (HINDI)'),
      ),
    ).toBe(true);
    expect(
      groqMock.mock.calls.some(
        ([args]) =>
          args.systemPrompt.includes('FORMAT REQUIREMENT — QUICK REVISION BRIEF') &&
          args.systemPrompt.includes('DEPTH REQUIREMENT (SHORT)'),
      ),
    ).toBe(true);
  });

  it('automatically falls back between Gemini and Groq and rejects invalid inputs', async () => {
    const geminiFail = vi.fn().mockRejectedValue(new Error('Gemini rate limit'));
    const groqSuccess = vi.fn().mockResolvedValue({
      text: '## Fallback Notes\n- Recovered cleanly via Groq.',
      model: 'openai/gpt-oss-20b',
    });

    const engine = createDualAiEngine({
      callGroq: groqSuccess,
      callGemini: geminiFail,
      getConfig: () => TEST_CONFIG,
    });

    const store = createSavedNotesStore({
      storageFilePath: path.join(tempDir, 'fallback-notes.json'),
      enableSupabaseSync: false,
    });

    const app = createServerApp({
      engine,
      notesStore: store,
      rateLimitPerMinute: 100,
    });

    const fallbackRes = await request(app).post('/api/notes/generate').send({
      topic: 'Newton Laws of Motion',
      style: 'Formula Sheet',
      language: 'en',
      detailLevel: 'detailed',
      provider: 'gemini',
    });

    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.providerUsed).toBe('groq');
    expect(fallbackRes.body.fallbackUsed).toBe(true);
    expect(fallbackRes.body.fallbackReason).toMatch(/rate limit/i);

    const badTopic = await request(app).post('/api/notes/generate').send({
      topic: 'A',
      style: 'Structured Outline',
      language: 'en',
      detailLevel: 'short',
    });
    expect(badTopic.status).toBe(400);

    const badStyle = await request(app).post('/api/notes/generate').send({
      topic: 'Physics Mechanics',
      style: 'Invalid Style',
      language: 'en',
      detailLevel: 'short',
    });
    expect(badStyle.status).toBe(400);

    const oversizedSource = await request(app).post('/api/notes/generate').send({
      topic: 'Biology',
      sourceMaterial: 'x'.repeat(12_500),
      style: 'Structured Outline',
      language: 'en',
      detailLevel: 'short',
    });
    expect(oversizedSource.status).toBe(400);
  });

  it('isolates saved notes strictly per authenticated user across list, create, and delete', async () => {
    const store = createSavedNotesStore({
      storageFilePath: path.join(tempDir, 'user-isolated-notes.json'),
      enableSupabaseSync: false,
    });

    const verifyAuthToken = vi.fn(async (token: string) => {
      if (token === 'token-alice') {
        return { id: 'user-alice', email: 'alice@edunova.ai' };
      }
      if (token === 'token-bob') {
        return { id: 'user-bob', email: 'bob@edunova.ai' };
      }
      return null;
    });

    const engine = createDualAiEngine({ getConfig: () => TEST_CONFIG });
    const app = createServerApp({
      engine,
      notesStore: store,
      verifyAuthToken,
      rateLimitPerMinute: 100,
    });

    // Unauthenticated requests are blocked
    const unauthGet = await request(app).get('/api/notes/saved');
    expect(unauthGet.status).toBe(401);

    const invalidTokenPost = await request(app)
      .post('/api/notes/saved')
      .set('Authorization', 'Bearer expired-token')
      .send({
        topic: 'Chemistry',
        style: 'Structured Outline',
        language: 'en',
        detailLevel: 'short',
        content: '# Acids and Bases',
      });
    expect(invalidTokenPost.status).toBe(401);

    // Alice saves a note
    const aliceSave = await request(app)
      .post('/api/notes/saved')
      .set('Authorization', 'Bearer token-alice')
      .send({
        title: 'Quantum Mechanics',
        topic: 'Quantum Mechanics',
        style: 'Formula Sheet',
        language: 'en',
        detailLevel: 'detailed',
        content: '# Planck Law\nE = hf',
        providerUsed: 'gemini',
      });
    expect(aliceSave.status).toBe(201);
    const aliceNoteId = aliceSave.body.note.id as string;

    // Alice lists her own notes
    const aliceList = await request(app)
      .get('/api/notes/saved')
      .set('Authorization', 'Bearer token-alice');
    expect(aliceList.status).toBe(200);
    expect(aliceList.body.notes).toHaveLength(1);
    expect(aliceList.body.notes[0].id).toBe(aliceNoteId);

    // Bob cannot see or delete Alice's notes
    const bobList = await request(app)
      .get('/api/notes/saved')
      .set('Authorization', 'Bearer token-bob');
    expect(bobList.status).toBe(200);
    expect(bobList.body.notes).toHaveLength(0);

    const bobDeleteAlice = await request(app)
      .delete(`/api/notes/saved/${aliceNoteId}`)
      .set('Authorization', 'Bearer token-bob');
    expect(bobDeleteAlice.status).toBe(404);

    // Alice can delete her own note
    const aliceDelete = await request(app)
      .delete(`/api/notes/saved/${aliceNoteId}`)
      .set('Authorization', 'Bearer token-alice');
    expect(aliceDelete.status).toBe(200);
    expect(aliceDelete.body.deleted).toBe(true);
  });

  it('builds a valid, readable multi-section study guide PDF via buildNotesPdfDocument', async () => {
    const markdown = [
      '# Cellular Respiration',
      '## Key Formula',
      '| Stage | ATP Yield | Location |',
      '| --- | --- | --- |',
      '| Glycolysis | 2 ATP | Cytosol |',
      '| Krebs Cycle | 2 ATP | Mitochondrial Matrix |',
      '',
      '```text',
      'C6H12O6 + 6O2 -> 6CO2 + 6H2O + ATP',
      '```',
      '',
      '- **Pyruvate** enters the mitochondria in aerobic respiration.',
    ].join('\n');

    const { doc, fileName } = buildNotesPdfDocument({
      title: 'Cellular Respiration',
      style: 'Formula Sheet',
      language: 'en',
      detailLevel: 'detailed',
      content: markdown,
      generatedDate: 'Dec 2, 2026',
    });

    expect(fileName).toBe('cellular-respiration-formula-sheet.pdf');

    const pdfBytes = Buffer.from(doc.output('arraybuffer'));
    expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const extracted = await extractPdfPages(pdfBytes);
    expect(extracted.pageCount).toBeGreaterThanOrEqual(1);
    const fullText = extracted.pages.map((p) => p.text).join('\n');
    expect(fullText).toContain('EDUNOVA AI');
    expect(fullText).toContain('Cellular Respiration');
    expect(fullText).toContain('Glycolysis');
    expect(fullText).toContain('C6H12O6');
  });
});
