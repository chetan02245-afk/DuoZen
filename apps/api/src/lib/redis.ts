import { Redis } from 'ioredis';
import { env } from '../config/env.js';

export const isLocalMemoryRedis = env.REDIS_URL.startsWith('memory://');

export function createRedisClient(name: string): Redis | null {
  if (isLocalMemoryRedis) {
    return null;
  }

  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: true,
  });

  client.on('error', (err) => {
    if (env.NODE_ENV !== 'test') {
      console.error(`[Redis:${name}] error:`, err.message);
    }
  });

  return client;
}

export const redis = createRedisClient('primary');
