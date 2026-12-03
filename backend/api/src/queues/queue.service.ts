import { Queue } from 'bullmq';
import { getRedisClient, isRedisAvailable } from '../config/redis';
import { logger } from '../config/logger';

export const QUEUE_NAMES = {
  HOLD_EXPIRATION: 'hold-expiration',
  NOTIFICATIONS: 'notifications',
  PAYMENT_RECONCILIATION: 'payment-reconciliation',
  CACHE_MAINTENANCE: 'cache-maintenance',
  IDEMPOTENCY_CLEANUP: 'idempotency-cleanup',
} as const;

const queues = new Map<string, Queue>();

export function getQueue(name: string): Queue | null {
  if (!isRedisAvailable()) {
    return null;
  }
  if (!queues.has(name)) {
    const connection = getRedisClient();
    const queue = new Queue(name, {
      connection: connection as never,
      defaultJobOptions: {
        attempts: 4,
        backoff: {
          type: 'exponential',
          delay: 1500,
        },
        removeOnComplete: 100,
        removeOnFail: false,
      },
    });
    queues.set(name, queue);
  }
  return queues.get(name)!;
}

export async function enqueueJob<T extends Record<string, unknown>>(
  queueName: string,
  jobName: string,
  data: T,
  options?: { jobId?: string; delay?: number }
): Promise<boolean> {
  try {
    const queue = getQueue(queueName);
    if (!queue) {
      logger.debug({ queueName, jobName }, 'Redis unavailable; skipping background enqueue');
      return false;
    }
    await queue.add(jobName, data, options);
    return true;
  } catch (err) {
    logger.warn({ err: (err as Error).message, queueName, jobName }, 'Failed to enqueue background job');
    return false;
  }
}

export async function closeQueues(): Promise<void> {
  await Promise.all(Array.from(queues.values()).map((q) => q.close().catch(() => {})));
  queues.clear();
}
