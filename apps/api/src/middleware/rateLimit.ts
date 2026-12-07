import type { NextFunction, Request, Response } from 'express';
import { isLocalMemoryRedis, redis } from '../lib/redis.js';
import { hashSensitiveValue } from '../lib/crypto.js';

const memoryBuckets = new Map<string, { count: number; expiresAt: number }>();

function checkMemoryRateLimit(key: string, windowSeconds: number): { current: number; ttl: number } {
  const now = Date.now();
  const existing = memoryBuckets.get(key);
  if (!existing || existing.expiresAt <= now) {
    const expiresAt = now + windowSeconds * 1000;
    memoryBuckets.set(key, { count: 1, expiresAt });
    return { current: 1, ttl: windowSeconds };
  }
  existing.count += 1;
  return {
    current: existing.count,
    ttl: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)),
  };
}

export function createRedisRateLimiter(options: {
  windowSeconds: number;
  maxRequests: number;
  prefix: string;
}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const ip =
      (req.headers['cf-connecting-ip'] as string | undefined) ??
      (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ??
      req.ip ??
      'unknown';

    const key = `rl:${options.prefix}:${hashSensitiveValue(ip)}`;

    try {
      let current: number;
      let ttl: number;

      if (isLocalMemoryRedis || !redis) {
        ({ current, ttl } = checkMemoryRateLimit(key, options.windowSeconds));
      } else {
        if (redis.status === 'wait') {
          await redis.connect();
        }
        current = await redis.incr(key);
        if (current === 1) {
          await redis.expire(key, options.windowSeconds);
        }
        ttl = await redis.ttl(key);
      }

      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - current)));
      res.setHeader('X-RateLimit-Reset', String(Math.max(0, ttl)));

      if (current > options.maxRequests) {
        res.status(429).json({
          error: 'Rate limit exceeded. Please pause briefly and try again.',
          retryAfterSeconds: Math.max(1, ttl),
        });
        return;
      }

      next();
    } catch {
      next();
    }
  };
}
