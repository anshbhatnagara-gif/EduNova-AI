// @vitest-environment node
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import { createNeuroCoreClient } from '../services/neurocoreClient';

const SECRET = 'super-secret-neurocore-token-do-not-expose';

function makeConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 3001,
    allowedOrigin: 'http://localhost:5173',
    groqApiKey: 'test-groq-key',
    geminiApiKey: 'test-gemini-key',
    groqModel: 'openai/gpt-oss-20b',
    geminiModel: 'gemini-3.5-flash-lite',
    neurocoreBaseUrl: 'http://127.0.0.1:8001',
    neurocoreInternalSecret: SECRET,
    neurocoreTimeoutMs: 5000,
    ...overrides,
  };
}

describe('Express-to-NeuroCore Internal Communication & Health Checks', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('connects cleanly to NeuroCore /internal/v1/status with X-NeuroCore-Secret and unique X-Request-Id headers', async () => {
    const seenRequestIds: string[] = [];

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe('http://127.0.0.1:8001/internal/v1/status');
      const headers = new Headers(init?.headers);
      expect(headers.get('X-NeuroCore-Secret')).toBe(SECRET);
      const reqId = headers.get('X-Request-Id');
      expect(reqId).toBeTruthy();
      seenRequestIds.push(reqId!);

      return new Response(
        JSON.stringify({
          status: 'ok',
          engine: 'neurocore',
          version: '0.1.0',
          environment: 'development',
          authenticated: true,
          capabilities: ['health', 'internal-auth'],
          request_id: reqId,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const neurocoreClient = createNeuroCoreClient({
      fetchFn: fetchMock,
      getConfig: () => makeConfig(),
    });
    const engine = createDualAiEngine({ getConfig: () => makeConfig() });
    const app = createServerApp({ engine, neurocoreClient });

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.dualAi.providers.groqConfigured).toBe(true);
    expect(res.body.neurocore).toMatchObject({
      status: 'connected',
      engine: 'neurocore',
      configured: true,
      reachable: true,
      authenticated: true,
      version: '0.1.0',
      capabilities: ['health', 'internal-auth'],
    });

    const res2 = await request(app).get('/api/health/neurocore');
    expect(res2.status).toBe(200);
    expect(res2.body.status).toBe('connected');
    expect(seenRequestIds).toHaveLength(2);
    expect(seenRequestIds[0]).not.toBe(seenRequestIds[1]);

    // Existing /api/ai/health behavior stays unchanged
    const aiHealth = await request(app).get('/api/ai/health');
    expect(aiHealth.status).toBe(200);
    expect(aiHealth.body.neurocore).toBeUndefined();

    expect(JSON.stringify(res.body)).not.toContain(SECRET);
    expect(JSON.stringify(res2.body)).not.toContain(SECRET);
  });

  it('reports not_configured cleanly without calling fetch when NEUROCORE_INTERNAL_SECRET or URL is missing', async () => {
    const fetchMock = vi.fn();

    const noSecretClient = createNeuroCoreClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      getConfig: () => makeConfig({ neurocoreInternalSecret: '' }),
    });
    const engine = createDualAiEngine({ getConfig: () => makeConfig() });
    const app = createServerApp({ engine, neurocoreClient: noSecretClient });

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.neurocore).toMatchObject({
      status: 'not_configured',
      engine: 'neurocore',
      configured: false,
      reachable: false,
      authenticated: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const badUrlClient = createNeuroCoreClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      getConfig: () => makeConfig({ neurocoreBaseUrl: 'ftp://invalid-host' }),
    });
    const badUrlReport = await badUrlClient.getStatus();
    expect(badUrlReport.status).toBe('not_configured');
    expect(badUrlReport.configured).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('handles HTTP 401/403 authentication errors without failing Express health checks or leaking secrets', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ detail: 'Invalid internal authentication secret.' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const neurocoreClient = createNeuroCoreClient({
      fetchFn: fetchMock,
      getConfig: () => makeConfig(),
    });
    const app = createServerApp({
      engine: createDualAiEngine({ getConfig: () => makeConfig() }),
      neurocoreClient,
    });

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.neurocore).toMatchObject({
      status: 'unavailable',
      configured: true,
      reachable: true,
      authenticated: false,
    });
    expect(res.body.neurocore.reason).toMatch(/rejected/i);
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
    expect(logSpy).not.toHaveBeenCalled();
    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('handles ECONNREFUSED safely and keeps Express health returning 200', async () => {
    const connErr = Object.assign(new Error(`connect ECONNREFUSED ${SECRET}`), {
      code: 'ECONNREFUSED',
    });
    const fetchMock = vi.fn().mockRejectedValue(connErr);

    const neurocoreClient = createNeuroCoreClient({
      fetchFn: fetchMock as unknown as typeof fetch,
      getConfig: () => makeConfig(),
    });
    const app = createServerApp({
      engine: createDualAiEngine({ getConfig: () => makeConfig() }),
      neurocoreClient,
    });

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.neurocore).toMatchObject({
      status: 'unavailable',
      configured: true,
      reachable: false,
      authenticated: false,
    });
    expect(res.body.neurocore.reason).toMatch(/refused|offline/i);
    expect(JSON.stringify(res.body)).not.toContain(SECRET);
  });

  it('handles request timeouts safely without hanging or exposing secret', async () => {
    const timeoutErr = Object.assign(
      new Error(`Timed out sending ${SECRET}`),
      { name: 'TimeoutError' },
    );

    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      expect(init?.signal).toBeDefined();
      throw timeoutErr;
    }) as unknown as typeof fetch;

    const neurocoreClient = createNeuroCoreClient({
      fetchFn: fetchMock,
      getConfig: () => makeConfig({ neurocoreTimeoutMs: 750 }),
    });

    const report = await neurocoreClient.getStatus();
    expect(report).toMatchObject({
      status: 'unavailable',
      configured: true,
      reachable: false,
      authenticated: false,
    });
    expect(report.reason).toMatch(/timed out after 750ms/i);
    expect(JSON.stringify(report)).not.toContain(SECRET);
  });

  it('rejects malformed JSON and invalid status payload schemas safely', async () => {
    const malformedJsonFetch = vi.fn(async () => {
      return new Response('<html>502 Bad Gateway</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }) as unknown as typeof fetch;

    const client1 = createNeuroCoreClient({
      fetchFn: malformedJsonFetch,
      getConfig: () => makeConfig(),
    });
    const report1 = await client1.getStatus();
    expect(report1.status).toBe('unavailable');
    expect(report1.reason).toMatch(/malformed json/i);

    const badSchemaFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          status: 'ok',
          engine: 'other-engine',
          version: '0.1.0',
          authenticated: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const client2 = createNeuroCoreClient({
      fetchFn: badSchemaFetch,
      getConfig: () => makeConfig(),
    });
    const report2 = await client2.getStatus();
    expect(report2.status).toBe('unavailable');
    expect(report2.reason).toMatch(/invalid status payload/i);
  });
});
