import Redis from 'ioredis';
import { env } from './env';
import { logger } from './logger';

let redisClient: Redis | null = null;
let redisAvailable = false;

export function getRedisClient(): Redis {
  if (!redisClient) {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy(times) {
        if (times > 5) return null;
        return Math.min(times * 250, 2000);
      },
    });

    redisClient.on('ready', () => {
      redisAvailable = true;
      logger.info('Redis connection ready');
    });

    redisClient.on('error', (err) => {
      redisAvailable = false;
      logger.warn({ err: err.message }, 'Redis connection error');
    });

    redisClient.on('close', () => {
      redisAvailable = false;
    });
  }
  return redisClient;
}

export async function connectRedis(): Promise<boolean> {
  try {
    const client = getRedisClient();
    if (client.status === 'wait') {
      await client.connect();
    }
    await client.ping();
    redisAvailable = true;
    return true;
  } catch (err) {
    redisAvailable = false;
    logger.warn({ err }, 'Redis unavailable; continuing with degraded cache fallback');
    return false;
  }
}

export async function checkRedisHealth(): Promise<boolean> {
  try {
    const client = getRedisClient();
    if (client.status !== 'ready') return false;
    const pong = await client.ping();
    return pong === 'PONG';
  } catch {
    return false;
  }
}

export function isRedisAvailable(): boolean {
  return redisAvailable;
}

export async function invalidateSearchCache(): Promise<void> {
  if (!redisAvailable || !redisClient) return;
  try {
    const keys = await redisClient.keys('ts:search:*');
    if (keys.length > 0) {
      await redisClient.del(...keys);
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Failed to invalidate search cache');
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit().catch(() => redisClient?.disconnect());
    redisClient = null;
    redisAvailable = false;
  }
}
