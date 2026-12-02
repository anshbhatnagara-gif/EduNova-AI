// @vitest-environment node
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import { buildTutorSystemPrompt, selectAiProviders } from '../services/smartRouter';

const TEST_CONFIG: ServerConfig = {
  port: 3001,
  allowedOrigin: 'http://localhost:5173',
  groqApiKey: 'test-groq-secret-should-not-leak',
  geminiApiKey: 'test-gemini-secret-should-not-leak',
  groqModel: 'openai/gpt-oss-20b',
  geminiModel: 'gemini-3.5-flash-lite',
};

describe('EduNova Dual AI Backend API & Smart Routing', () => {
  it('routes simple/quiz prompts to Groq and coding/complex/doc prompts to Gemini in auto mode', () => {
    const simpleDecision = selectAiProviders({
      provider: 'auto',
      taskType: 'chat',
      mode: 'Concept Tutor',
      message: 'What is photosynthesis?',
    });
    expect(simpleDecision.primary).toBe('groq');
    expect(simpleDecision.secondary).toBe('gemini');

    const codingDecision = selectAiProviders({
      provider: 'auto',
      taskType: 'chat',
      mode: 'Concept Tutor',
      message: 'Debug this TypeScript function: const x = () => {}',
    });
    expect(codingDecision.primary).toBe('gemini');
    expect(codingDecision.secondary).toBe('groq');

    const stepDecision = selectAiProviders({
      provider: 'auto',
      taskType: 'chat',
      mode: 'Step-by-Step',
      message: 'Explain derivatives',
    });
    expect(stepDecision.primary).toBe('gemini');
  });

  it('builds system prompts supporting English and Hindi responses', () => {
    expect(buildTutorSystemPrompt('Concept Tutor', 'hi')).toMatch(/Hindi/i);
    expect(buildTutorSystemPrompt('Exam Prep', 'en')).toMatch(/English/i);
    expect(buildTutorSystemPrompt('Step-by-Step', 'auto')).toMatch(
      /Hindi.*English/i,
    );
  });

  it('returns health status without exposing raw API keys', async () => {
    const engine = createDualAiEngine({
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({ engine });

    const res = await request(app).get('/api/ai/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ok',
      providers: {
        groqConfigured: true,
        geminiConfigured: true,
      },
      models: {
        groq: 'openai/gpt-oss-20b',
        gemini: 'gemini-3.5-flash-lite',
      },
    });
    expect(JSON.stringify(res.body)).not.toContain('test-groq-secret');
    expect(JSON.stringify(res.body)).not.toContain('test-gemini-secret');
  });

  it('validates invalid request payloads with HTTP 400', async () => {
    const engine = createDualAiEngine({
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({ engine });

    const emptyRes = await request(app)
      .post('/api/ai/chat')
      .send({ message: '   ' });
    expect(emptyRes.status).toBe(400);

    const badProviderRes = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'Hello', provider: 'unknown' });
    expect(badProviderRes.status).toBe(400);

    const badHistoryRes = await request(app)
      .post('/api/ai/chat')
      .send({
        message: 'Hello',
        history: [{ role: 'system', content: 'invalid role' }],
      });
    expect(badHistoryRes.status).toBe(400);
  });

  it('automatically falls back from primary Groq to secondary Gemini on failure', async () => {
    const callGroq = vi
      .fn()
      .mockRejectedValue(new Error('Groq upstream timeout'));
    const callGemini = vi.fn().mockResolvedValue({
      text: 'Gemini fallback answer for student.',
      model: 'gemini-3.5-flash-lite',
    });

    const engine = createDualAiEngine({
      callGroq,
      callGemini,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({ engine });

    const res = await request(app).post('/api/ai/chat').send({
      message: 'Explain osmosis simply',
      provider: 'auto',
      mode: 'Concept Tutor',
      language: 'en',
    });

    expect(res.status).toBe(200);
    expect(callGroq).toHaveBeenCalledTimes(1);
    expect(callGemini).toHaveBeenCalledTimes(1);
    expect(res.body).toMatchObject({
      reply: 'Gemini fallback answer for student.',
      providerUsed: 'gemini',
      primaryProvider: 'groq',
      fallbackUsed: true,
    });
  });

  it('automatically falls back from Gemini to Groq for coding prompts when Gemini fails', async () => {
    const callGemini = vi.fn().mockRejectedValue(new Error('Gemini 503'));
    const callGroq = vi.fn().mockResolvedValue({
      text: 'Groq fallback code explanation.',
      model: 'openai/gpt-oss-20b',
    });

    const engine = createDualAiEngine({
      callGroq,
      callGemini,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({ engine });

    const res = await request(app).post('/api/ai/chat').send({
      message: 'Debug this Python recursion function',
      provider: 'auto',
    });

    expect(res.status).toBe(200);
    expect(callGemini).toHaveBeenCalledTimes(1);
    expect(callGroq).toHaveBeenCalledTimes(1);
    expect(res.body.providerUsed).toBe('groq');
    expect(res.body.primaryProvider).toBe('gemini');
    expect(res.body.fallbackUsed).toBe(true);
  });

  it('returns HTTP 502 when both AI providers fail', async () => {
    const callGroq = vi.fn().mockRejectedValue(new Error('Groq down'));
    const callGemini = vi.fn().mockRejectedValue(new Error('Gemini down'));

    const engine = createDualAiEngine({
      callGroq,
      callGemini,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({ engine });

    const res = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'What is gravity?' });

    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/Both AI providers failed/i);
  });

  it('enforces rate limiting on /api/ai/chat with HTTP 429', async () => {
    const callGroq = vi.fn().mockResolvedValue({
      text: 'OK',
      model: 'openai/gpt-oss-20b',
    });
    const engine = createDualAiEngine({
      callGroq,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({ engine, rateLimitPerMinute: 2 });

    const first = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'Hi 1' });
    const second = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'Hi 2' });
    const third = await request(app)
      .post('/api/ai/chat')
      .send({ message: 'Hi 3' });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(third.body.error).toMatch(/Rate limit reached/i);
  });
});
