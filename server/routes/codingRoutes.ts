import { Router, type Response } from 'express';
import {
  createRequireAuthMiddleware,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/authMiddleware';
import { createAiRateLimiter } from '../middleware/rateLimiter';
import {
  createCodingAiService,
  sanitizeCodingErrorMessage,
} from '../services/codingAiService';
import type { DualAiEngine } from '../services/dualAiEngine';
import {
  createNeuroCoreClient,
  type NeuroCoreClient,
} from '../services/neurocoreClient';
import type { AiLanguage, ProviderPreference } from '../types/ai';

const MAX_CODE_CHARS = 50_000;
const MAX_PROMPT_CHARS = 4_000;
const LANGUAGE_PATTERN = /^[A-Za-z0-9_+.#-]{1,40}$/;

const VALID_PROVIDERS = new Set<ProviderPreference>([
  'auto',
  'groq',
  'gemini',
  'neurocore',
]);
const VALID_OUTPUT_LANGUAGES = new Set<AiLanguage>(['auto', 'en', 'hi']);
const VALID_DIFFICULTIES = new Set(['basic', 'intermediate', 'advanced']);

export interface CodingRoutesOptions {
  engine: DualAiEngine;
  neurocoreClient?: NeuroCoreClient;
  rateLimitPerMinute?: number;
  verifyAuthToken?: TokenVerifier;
}

function parseProvider(raw: unknown): ProviderPreference | null {
  if (raw === undefined) return 'auto';
  return VALID_PROVIDERS.has(raw as ProviderPreference)
    ? (raw as ProviderPreference)
    : null;
}

function parseOutputLanguage(raw: unknown): AiLanguage | null {
  if (raw === undefined) return 'en';
  return VALID_OUTPUT_LANGUAGES.has(raw as AiLanguage)
    ? (raw as AiLanguage)
    : null;
}

function parseLanguageHint(raw: unknown): string | null {
  if (raw === undefined) return 'auto';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return 'auto';
  return LANGUAGE_PATTERN.test(trimmed) ? trimmed : null;
}

function validateCodeField(
  res: Response,
  rawCode: unknown,
): string | null {
  if (typeof rawCode !== 'string' || !rawCode.trim()) {
    res.status(400).json({ error: 'code must be a non-empty string.' });
    return null;
  }
  if (rawCode.length > MAX_CODE_CHARS) {
    res.status(413).json({
      error: `Submitted code exceeds the ${MAX_CODE_CHARS.toLocaleString()} character limit.`,
    });
    return null;
  }
  return rawCode;
}

export function createCodingRoutes(options: CodingRoutesOptions) {
  const router = Router();
  const limiter = createAiRateLimiter(options.rateLimitPerMinute ?? 30);
  const requireAuth = createRequireAuthMiddleware(options.verifyAuthToken);
  const neurocore = options.neurocoreClient ?? createNeuroCoreClient();
  const codingAi = createCodingAiService(options.engine, neurocore);

  router.post(
    '/analyze',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = validateCodeField(res, body.code);
      if (code === null) return;

      const language = parseLanguageHint(body.language);
      const provider = parseProvider(body.provider);
      const outputLanguage = parseOutputLanguage(body.outputLanguage);

      if (!language || !provider || !outputLanguage) {
        res.status(400).json({ error: 'Invalid coding analysis options.' });
        return;
      }

      const includeReview = body.includeReview === true;

      try {
        const result = await codingAi.analyzeAndReview({
          code,
          language,
          provider,
          outputLanguage,
          includeReview,
          requestId: req.header('x-request-id'),
        });
        if (result.requestId) res.setHeader('X-Request-Id', result.requestId);
        res.json(result);
      } catch (err) {
        res.status(502).json({
          error: sanitizeCodingErrorMessage(err, 'Unable to analyze code.'),
        });
      }
    },
  );

  router.post(
    '/debug',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = validateCodeField(res, body.code);
      if (code === null) return;

      const errorMessage =
        body.errorMessage === undefined
          ? undefined
          : typeof body.errorMessage === 'string'
            ? body.errorMessage.slice(0, MAX_PROMPT_CHARS)
            : null;
      const language = parseLanguageHint(body.language);
      const provider = parseProvider(body.provider);
      const outputLanguage = parseOutputLanguage(body.outputLanguage);

      if (
        errorMessage === null ||
        !language ||
        !provider ||
        !outputLanguage
      ) {
        res.status(400).json({ error: 'Invalid debugging request parameters.' });
        return;
      }

      try {
        const result = await codingAi.debugCode({
          code,
          errorMessage,
          language,
          provider,
          outputLanguage,
          requestId: req.header('x-request-id'),
        });
        if (result.requestId) res.setHeader('X-Request-Id', result.requestId);
        res.json(result);
      } catch (err) {
        res.status(502).json({
          error: sanitizeCodingErrorMessage(err, 'Unable to debug code.'),
        });
      }
    },
  );

  router.post(
    '/explain',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = validateCodeField(res, body.code);
      if (code === null) return;

      const prompt =
        body.prompt === undefined
          ? undefined
          : typeof body.prompt === 'string'
            ? body.prompt.slice(0, MAX_PROMPT_CHARS)
            : null;
      const language = parseLanguageHint(body.language);
      const provider = parseProvider(body.provider);
      const outputLanguage = parseOutputLanguage(body.outputLanguage);

      if (prompt === null || !language || !provider || !outputLanguage) {
        res.status(400).json({ error: 'Invalid explain request parameters.' });
        return;
      }

      try {
        const result = await codingAi.explainCode({
          code,
          prompt,
          language,
          provider,
          outputLanguage,
          requestId: req.header('x-request-id'),
        });
        if (result.requestId) res.setHeader('X-Request-Id', result.requestId);
        res.json(result);
      } catch (err) {
        res.status(502).json({
          error: sanitizeCodingErrorMessage(err, 'Unable to explain code.'),
        });
      }
    },
  );

  router.post(
    '/generate',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

      if (rawPrompt.length < 2) {
        res.status(400).json({
          error: 'prompt must be at least 2 characters long.',
        });
        return;
      }
      if (rawPrompt.length > MAX_PROMPT_CHARS) {
        res.status(413).json({
          error: `prompt exceeds the ${MAX_PROMPT_CHARS.toLocaleString()} character limit.`,
        });
        return;
      }

      const language = parseLanguageHint(body.language);
      const provider = parseProvider(body.provider);
      const outputLanguage = parseOutputLanguage(body.outputLanguage);
      const difficulty =
        body.difficulty === undefined
          ? 'intermediate'
          : String(body.difficulty);

      if (
        !language ||
        !provider ||
        !outputLanguage ||
        !VALID_DIFFICULTIES.has(difficulty)
      ) {
        res.status(400).json({ error: 'Invalid code generation options.' });
        return;
      }

      try {
        const result = await codingAi.generateCode({
          prompt: rawPrompt,
          language,
          difficulty: difficulty as 'basic' | 'intermediate' | 'advanced',
          provider,
          outputLanguage,
          requestId: req.header('x-request-id'),
        });
        if (result.requestId) res.setHeader('X-Request-Id', result.requestId);
        res.json(result);
      } catch (err) {
        res.status(502).json({
          error: sanitizeCodingErrorMessage(err, 'Unable to generate code.'),
        });
      }
    },
  );

  router.post(
    '/test-cases',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const code = validateCodeField(res, body.code);
      if (code === null) return;

      const language = parseLanguageHint(body.language);
      const provider = parseProvider(body.provider);
      const outputLanguage = parseOutputLanguage(body.outputLanguage);
      const maxCases =
        body.maxCases === undefined ? 8 : Number(body.maxCases);

      if (
        !language ||
        !provider ||
        !outputLanguage ||
        !Number.isInteger(maxCases) ||
        maxCases < 1 ||
        maxCases > 20
      ) {
        res.status(400).json({ error: 'Invalid test-case request options.' });
        return;
      }

      const enhanceWithAi = body.enhanceWithAi !== false;

      try {
        const result = await codingAi.generateTestCases({
          code,
          language,
          maxCases,
          enhanceWithAi,
          provider,
          outputLanguage,
          requestId: req.header('x-request-id'),
        });
        if (result.requestId) res.setHeader('X-Request-Id', result.requestId);
        res.json(result);
      } catch (err) {
        res.status(502).json({
          error: sanitizeCodingErrorMessage(
            err,
            'Unable to generate test cases.',
          ),
        });
      }
    },
  );

  return router;
}
