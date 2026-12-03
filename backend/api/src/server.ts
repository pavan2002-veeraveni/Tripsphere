import express from 'express';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { prisma } from './config/database';
import { connectRedis, closeRedis } from './config/redis';
import { closeQueues } from './queues/queue.service';

// Retain runtime import for serverless framework auto-detection
void express;

const app = createApp();
export default app;

async function bootstrap() {
  await prisma.$connect();
  await connectRedis();

  const server = app.listen(env.API_PORT, () => {
    logger.info(
      { port: env.API_PORT, prefix: env.API_PREFIX },
      `TripSphere Core Business API listening on port ${env.API_PORT}`
    );
  });

  const gracefulShutdown = async (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    server.close(async () => {
      await closeQueues();
      await closeRedis();
      await prisma.$disconnect();
      logger.info('TripSphere API shutdown complete');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

if (!process.env.VERCEL && !process.env.VERCEL_ENV) {
  bootstrap().catch((err) => {
    logger.fatal({ err }, 'Failed to start TripSphere API');
    process.exit(1);
  });
}
