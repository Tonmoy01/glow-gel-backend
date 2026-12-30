import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Creates an in-memory fixed-window rate limiter middleware.
 *
 * @param {{
 *   windowMs: number,
 *   max: number,
 *   message?: string,
 *   keyGenerator?: (req: import('express').Request) => string
 * }} options
 */
export function createRateLimiter({
  windowMs,
  max,
  message = 'Too many requests. Please try again later.',
  keyGenerator = (req) => req.ip || req.socket?.remoteAddress || 'unknown',
}) {
  /** @type {Map<string, { count: number, resetAt: number }>} */
  const hits = new Map();

  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) {
        hits.delete(key);
      }
    }
  }, Math.min(windowMs, 60_000));

  if (typeof cleanupInterval.unref === 'function') {
    cleanupInterval.unref();
  }

  function rateLimiter(req, res, next) {
    const now = Date.now();
    const key = keyGenerator(req);
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.ceil((entry.resetAt - now) / 1000);

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, resetSeconds)));
      return next(new ApiError(429, message));
    }

    return next();
  }

  rateLimiter.reset = () => {
    hits.clear();
  };

  return rateLimiter;
}

export const loginRateLimiter = createRateLimiter({
  windowMs: env.loginRateLimitWindowMs,
  max: env.loginRateLimitMax,
  message: 'Too many login attempts. Please try again later.',
});

export const forgotPasswordRateLimiter = createRateLimiter({
  windowMs: env.loginRateLimitWindowMs,
  max: Math.max(env.loginRateLimitMax, 5),
  message: 'Too many password reset requests. Please try again later.',
});

export const publicOrderRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 1000 : 10,
  message: 'Too many order submissions. Please try again later.',
});
