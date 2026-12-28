import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

const minute = 60_000;

// Every question costs money, so each visitor and the whole site have a limit.
// The counts are kept in memory: they start over when the server restarts.
export function createQuestionLimits({ perVisitor = 10, perDay = 200 } = {}) {
  const limit = (options, error) =>
    rateLimit({
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) => res.status(429).json({ error }),
      ...options,
    });

  return [
    limit(
      { identifier: 'visitor', windowMs: 10 * minute, limit: perVisitor, keyGenerator: (req) => ipKeyGenerator(req.ip) },
      'too_many_questions',
    ),
    limit({ identifier: 'day', windowMs: 24 * 60 * minute, limit: perDay, keyGenerator: () => 'everyone' }, 'daily_limit'),
  ];
}
