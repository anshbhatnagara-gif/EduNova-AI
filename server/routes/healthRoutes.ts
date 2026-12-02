import { Router } from 'express';
import type { DualAiEngine } from '../services/dualAiEngine';
import type { NeuroCoreClient } from '../services/neurocoreClient';

export interface HealthRoutesOptions {
  engine: DualAiEngine;
  neurocoreClient: NeuroCoreClient;
}

export function createHealthRoutes(options: HealthRoutesOptions) {
  const router = Router();

  router.get('/', async (_req, res) => {
    const dualAi = options.engine.getHealth();
    const neurocore = await options.neurocoreClient.getStatus();

    // Express stays healthy (HTTP 200) even if NeuroCore is offline or unconfigured.
    res.status(200).json({
      status: 'ok',
      service: 'edunova-express-api',
      triEngine: {
        architecture: 'tri-engine',
        router: 'TriEngineRouter',
        engines: {
          groq: dualAi.providers.groqConfigured,
          gemini: dualAi.providers.geminiConfigured,
          neurocore: neurocore.status === 'connected',
        },
      },
      dualAi,
      neurocore,
    });
  });

  router.get('/neurocore', async (_req, res) => {
    const neurocore = await options.neurocoreClient.getStatus();
    res.status(200).json(neurocore);
  });

  return router;
}
