import { Router } from 'express';
import { createAiRateLimiter } from '../middleware/rateLimiter';
import { validateChatRequest } from '../middleware/validateChat';
import type { DualAiEngine } from '../services/dualAiEngine';
import type { ChatRequestInput } from '../types/ai';

export function createAiRoutes(
  engine: DualAiEngine,
  rateLimitPerMinute = 30,
) {
  const router = Router();
  const limiter = createAiRateLimiter(rateLimitPerMinute);

  router.get('/health', (_req, res) => {
    res.json(engine.getHealth());
  });

  router.post('/chat', limiter, validateChatRequest, async (_req, res) => {
    const payload = res.locals.chatRequest as ChatRequestInput;

    try {
      const result = await engine.generateReply(payload);
      res.json(result);
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Unable to reach AI providers right now. Please try again.';
      res.status(502).json({ error: message });
    }
  });

  return router;
}
