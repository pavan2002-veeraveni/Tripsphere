import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { logger } from './config/logger';
import { checkDatabaseHealth } from './config/database';
import { checkRedisHealth } from './config/redis';
import { swaggerSpec } from './config/swagger';
import { requestIdMiddleware } from './middleware/request-id';
import { globalRateLimiter } from './middleware/rate-limit';
import { errorHandler, notFoundHandler } from './middleware/error-handler';
import { authRoutes } from './modules/auth/auth.routes';
import { usersRoutes } from './modules/users/users.routes';
import { destinationsRoutes } from './modules/destinations/destinations.routes';
import { propertiesRoutes } from './modules/properties/properties.routes';
import { roomsRoutes } from './modules/rooms/rooms.routes';
import { inventoryRoutes } from './modules/inventory/inventory.routes';
import { ratePlansRoutes } from './modules/rate-plans/rate-plans.routes';
import { availabilityRoutes } from './modules/availability/availability.routes';
import { holdsRoutes } from './modules/holds/holds.routes';
import { reservationsRoutes } from './modules/reservations/reservations.routes';
import { guestsRoutes } from './modules/guests/guests.routes';
import { paymentsRoutes } from './modules/payments/payments.routes';
import { refundsRoutes } from './modules/refunds/refunds.routes';
import { itinerariesRoutes } from './modules/itineraries/itineraries.routes';
import { notificationsRoutes } from './modules/notifications/notifications.routes';
import { analyticsRoutes } from './modules/analytics/analytics.routes';
import { auditLogsRoutes } from './modules/audit-logs/audit-logs.routes';
import { adminRoutes } from './modules/admin/admin.routes';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: env.corsOriginsList,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'Idempotency-Key',
        'X-Request-Id',
        'X-Webhook-Signature',
        'X-Sandbox-Signature',
      ],
    })
  );

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );
  app.use(cookieParser());
  app.use(globalRateLimiter);

  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        genReqId: (_req, res) => res.locals.requestId,
      })
    );
  }

  let totalHttpRequests = 0;
  let totalHttpErrors = 0;
  app.use((_req: Request, res: Response, next) => {
    totalHttpRequests += 1;
    res.on('finish', () => {
      if (res.statusCode >= 500) totalHttpErrors += 1;
    });
    next();
  });

  // Health and readiness probes
  app.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'tripsphere-api',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.get('/ready', async (_req: Request, res: Response) => {
    const [dbReady, redisReady] = await Promise.all([checkDatabaseHealth(), checkRedisHealth()]);
    const status = dbReady ? 200 : 503;
    res.status(status).json({
      status: dbReady ? 'ready' : 'degraded',
      dependencies: {
        postgres: dbReady ? 'up' : 'down',
        redis: redisReady ? 'up' : 'degraded',
      },
    });
  });

  app.get('/metrics', async (_req: Request, res: Response) => {
    const [dbReady, redisReady] = await Promise.all([checkDatabaseHealth(), checkRedisHealth()]);
    const mem = process.memoryUsage();
    const lines = [
      '# HELP tripsphere_http_requests_total Total HTTP requests handled by Express API',
      '# TYPE tripsphere_http_requests_total counter',
      `tripsphere_http_requests_total ${totalHttpRequests}`,
      '# HELP tripsphere_http_errors_total Total 5xx responses returned by Express API',
      '# TYPE tripsphere_http_errors_total counter',
      `tripsphere_http_errors_total ${totalHttpErrors}`,
      '# HELP tripsphere_process_uptime_seconds Express API process uptime in seconds',
      '# TYPE tripsphere_process_uptime_seconds gauge',
      `tripsphere_process_uptime_seconds ${Math.floor(process.uptime())}`,
      '# HELP tripsphere_process_resident_memory_bytes Resident set size in bytes',
      '# TYPE tripsphere_process_resident_memory_bytes gauge',
      `tripsphere_process_resident_memory_bytes ${mem.rss}`,
      '# HELP tripsphere_postgres_up PostgreSQL connectivity status (1=up, 0=down)',
      '# TYPE tripsphere_postgres_up gauge',
      `tripsphere_postgres_up ${dbReady ? 1 : 0}`,
      '# HELP tripsphere_redis_up Redis connectivity status (1=up, 0=down)',
      '# TYPE tripsphere_redis_up gauge',
      `tripsphere_redis_up ${redisReady ? 1 : 0}`,
    ];
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(`${lines.join('\n')}\n`);
  });

  // OpenAPI / Swagger Docs
  app.get('/api/docs.json', (_req: Request, res: Response) => {
    res.json(swaggerSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

  // Versioned REST API routes
  const api = express.Router();
  api.use('/auth', authRoutes);
  api.use('/users', usersRoutes);
  api.use('/destinations', destinationsRoutes);
  api.use('/properties', propertiesRoutes);
  api.use('/', roomsRoutes);
  api.use('/inventory', inventoryRoutes);
  api.use('/rate-plans', ratePlansRoutes);
  api.use('/availability', availabilityRoutes);
  api.use('/holds', holdsRoutes);
  api.use('/reservations', reservationsRoutes);
  api.use('/guests', guestsRoutes);
  api.use('/', paymentsRoutes);
  api.use('/refunds', refundsRoutes);
  api.use('/itineraries', itinerariesRoutes);
  api.use('/notifications', notificationsRoutes);
  api.use('/analytics', analyticsRoutes);
  api.use('/audit-logs', auditLogsRoutes);
  api.use('/admin', adminRoutes);

  app.use(env.API_PREFIX, api);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
