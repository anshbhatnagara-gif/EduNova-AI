import rateLimit from 'express-rate-limit';

export function createAiRateLimiter(maxRequestsPerMinute = 30) {
  return rateLimit({
    windowMs: 60 * 1000,
    limit: maxRequestsPerMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      error:
        'Rate limit reached. Please wait a moment before sending another AI request.',
    },
  });
}
