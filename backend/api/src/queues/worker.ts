import { Worker, Job } from 'bullmq';
import { NotificationStatus, PaymentStatus, Prisma } from '@prisma/client';
import { connectRedis, closeRedis, getRedisClient } from '../config/redis';
import { prisma } from '../config/database';
import { logger } from '../config/logger';
import { QUEUE_NAMES, getQueue, closeQueues } from './queue.service';
import { expireOverdueHoldsBatch } from '../modules/holds/holds.service';
import { emailAdapter } from '../integrations/email.adapter';
import { verifyAndSettlePayment } from '../modules/payments/payments.service';

async function recordJobFailure(queueName: string, job: Job | undefined, err: Error) {
  try {
    await prisma.backgroundJobFailure.create({
      data: {
        queueName,
        jobId: job?.id ?? 'unknown',
        jobName: job?.name ?? 'unknown',
        payload: (job?.data ?? {}) as Prisma.InputJsonValue,
        error: err.message,
        stackTrace: err.stack?.slice(0, 4000) ?? null,
        attempts: job?.attemptsMade ?? 1,
      },
    });
  } catch (dbErr) {
    logger.error({ dbErr }, 'Failed to persist background_job_failures record');
  }
}

export async function startWorkers() {
  const connected = await connectRedis();
  if (!connected) {
    logger.error('Cannot start BullMQ workers without Redis');
    process.exit(1);
  }

  const connection = getRedisClient() as never;

  const holdWorker = new Worker(
    QUEUE_NAMES.HOLD_EXPIRATION,
    async () => {
      const expired = await expireOverdueHoldsBatch();
      if (expired > 0) {
        logger.info({ expired }, 'Expired overdue inventory holds');
      }
      return { expired };
    },
    { connection }
  );

  const notificationWorker = new Worker(
    QUEUE_NAMES.NOTIFICATIONS,
    async (job) => {
      const { notificationId, to, subject, body } = job.data as {
        notificationId: string;
        to: string;
        subject: string;
        body: string;
      };
      const result = await emailAdapter.sendEmail({ to, subject, body });
      await prisma.$transaction([
        prisma.notification.update({
          where: { id: notificationId },
          data: { status: result.delivered ? NotificationStatus.SENT : NotificationStatus.FAILED },
        }),
        prisma.notificationDeliveryLog.create({
          data: {
            notificationId,
            provider: result.provider,
            attemptNumber: job.attemptsMade + 1,
            status: result.delivered ? 'DELIVERED' : 'FAILED',
            providerMsgId: result.messageId,
            deliveredAt: result.delivered ? new Date() : null,
          },
        }),
      ]);
      return result;
    },
    { connection }
  );

  const paymentReconcileWorker = new Worker(
    QUEUE_NAMES.PAYMENT_RECONCILIATION,
    async () => {
      const stalePayments = await prisma.payment.findMany({
        where: {
          status: { in: [PaymentStatus.INTENT_CREATED, PaymentStatus.PENDING] },
          expiresAt: { lte: new Date() },
        },
        take: 25,
      });
      for (const p of stalePayments) {
        await verifyAndSettlePayment({
          paymentId: p.id,
          isPrivileged: true,
          simulateOutcome: 'TIMED_OUT',
        }).catch((err) => logger.warn({ err, paymentId: p.id }, 'Payment reconciliation item failed'));
      }
      return { reconciled: stalePayments.length };
    },
    { connection }
  );

  const idempotencyWorker = new Worker(
    QUEUE_NAMES.IDEMPOTENCY_CLEANUP,
    async () => {
      const deleted = await prisma.idempotencyKey.deleteMany({
        where: { expiresAt: { lte: new Date() } },
      });
      return { deleted: deleted.count };
    },
    { connection }
  );

  const cacheWorker = new Worker(
    QUEUE_NAMES.CACHE_MAINTENANCE,
    async () => {
      const redis = getRedisClient();
      const keys = await redis.keys('ts:search:*');
      if (keys.length > 0) {
        await redis.del(...keys);
      }
      return { clearedKeys: keys.length };
    },
    { connection }
  );

  const workers = [
    holdWorker,
    notificationWorker,
    paymentReconcileWorker,
    idempotencyWorker,
    cacheWorker,
  ];

  for (const w of workers) {
    w.on('failed', (job, err) => {
      logger.error({ queue: w.name, jobId: job?.id, err: err.message }, 'BullMQ job failed');
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        recordJobFailure(w.name, job, err);
      }
    });
  }

  // Schedule recurring repeatable jobs
  await getQueue(QUEUE_NAMES.HOLD_EXPIRATION)?.add(
    'sweep-expired-holds',
    {},
    { repeat: { every: 60_000 }, jobId: 'recurring-sweep-holds' }
  );
  await getQueue(QUEUE_NAMES.PAYMENT_RECONCILIATION)?.add(
    'reconcile-stale-payments',
    {},
    { repeat: { every: 120_000 }, jobId: 'recurring-reconcile-payments' }
  );
  await getQueue(QUEUE_NAMES.IDEMPOTENCY_CLEANUP)?.add(
    'cleanup-idempotency-keys',
    {},
    { repeat: { every: 3_600_000 }, jobId: 'recurring-cleanup-idempotency' }
  );

  logger.info('TripSphere BullMQ workers started successfully');

  const shutdown = async () => {
    logger.info('Shutting down BullMQ workers...');
    await Promise.all(workers.map((w) => w.close()));
    await closeQueues();
    await closeRedis();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  startWorkers().catch((err) => {
    logger.fatal({ err }, 'Worker crashed on startup');
    process.exit(1);
  });
}
