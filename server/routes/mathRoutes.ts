import { Router } from 'express';
import {
  createRequireAuthMiddleware,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/authMiddleware';
import { createAiRateLimiter } from '../middleware/rateLimiter';
import {
  buildVerifiedMathExplainPrompt,
  type DualAiEngine,
} from '../services/dualAiEngine';
import {
  createNeuroCoreClient,
  handleNeuroCoreRouteError,
  type NeuroCoreClient,
} from '../services/neurocoreClient';
import type { AiLanguage } from '../types/ai';
import type { MathOperation } from '../types/neurocore';

const VALID_OPERATIONS = new Set<MathOperation>([
  'evaluate',
  'simplify',
  'solve',
]);
const VALID_LANGUAGES = new Set<AiLanguage>(['auto', 'en', 'hi']);
const VARIABLE_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

export interface MathRoutesOptions {
  engine?: DualAiEngine;
  neurocoreClient?: NeuroCoreClient;
  rateLimitPerMinute?: number;
  verifyAuthToken?: TokenVerifier;
}

export function createMathRoutes(options: MathRoutesOptions = {}) {
  const router = Router();
  const limiter = createAiRateLimiter(options.rateLimitPerMinute ?? 30);
  const requireAuth = createRequireAuthMiddleware(options.verifyAuthToken);
  const neurocore = options.neurocoreClient ?? createNeuroCoreClient();

  router.post(
    '/solve',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;

      const rawExpr = typeof body.expression === 'string' ? body.expression : '';
      const trimmed = rawExpr.trim();
      if (!trimmed || trimmed.length > 250) {
        res.status(400).json({
          error: 'expression must be between 1 and 250 characters.',
        });
        return;
      }

      const operation =
        body.operation === undefined
          ? 'simplify'
          : (body.operation as MathOperation);
      if (!VALID_OPERATIONS.has(operation)) {
        res.status(400).json({
          error: 'operation must be evaluate, simplify, or solve.',
        });
        return;
      }

      const variable =
        body.variable === undefined
          ? 'x'
          : typeof body.variable === 'string'
            ? body.variable.trim()
            : '';
      if (!VARIABLE_PATTERN.test(variable) || variable.length > 16) {
        res.status(400).json({
          error: 'variable must be a valid identifier (1–16 characters).',
        });
        return;
      }

      const explain = body.explain === true;
      const language: AiLanguage =
        body.language === undefined
          ? 'en'
          : VALID_LANGUAGES.has(body.language as AiLanguage)
            ? (body.language as AiLanguage)
            : 'en';

      try {
        const result = await neurocore.solveMath(
          {
            expression: rawExpr,
            operation,
            variable,
          },
          { requestId: req.header('x-request-id') },
        );

        res.setHeader('X-Request-Id', result.requestId);

        if (explain && options.engine) {
          try {
            const { message, systemPrompt } = buildVerifiedMathExplainPrompt(
              result,
              variable,
              language,
              'Step-by-Step',
            );
            const llmExplanation = await options.engine.generateWithSystemPrompt({
              message,
              history: [],
              systemPrompt,
              provider: 'auto',
              taskType: 'pdf',
              mode: 'Step-by-Step',
              language,
              routingMessage: 'explain math derivation step by step',
            });

            res.json({
              ...result,
              explanation: llmExplanation.reply,
              explanationProvider: llmExplanation.providerUsed,
              hybridUsed: true,
              enginesInvolved: ['neurocore', llmExplanation.providerUsed],
            });
            return;
          } catch {
            // Gracefully return deterministic NeuroCore result even if LLM explanation fails
          }
        }

        res.json(result);
      } catch (err) {
        handleNeuroCoreRouteError(
          res,
          err,
          'Unable to evaluate math expression.',
        );
      }
    },
  );

  return router;
}
