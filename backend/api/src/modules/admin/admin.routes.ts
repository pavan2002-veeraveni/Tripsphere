import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { RoleCode, UserStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { buildPagination, paginationQuerySchema } from '../../common/pagination';
import { sendSuccess } from '../../common/response';
import { NotFoundError } from '../../common/errors';
import { recordAuditLog } from '../audit-logs/audit.service';
import { checkDatabaseHealth } from '../../config/database';
import { checkRedisHealth } from '../../config/redis';
import { pythonServiceClient } from '../../integrations/python.client';
import { paymentAdapter } from '../../integrations/payment.adapter';
import { emailAdapter } from '../../integrations/email.adapter';
import { mapsAdapter } from '../../integrations/maps.adapter';
import { hotelInventoryAdapter } from '../../integrations/inventory-sync.adapter';

const router = Router();

router.use(authenticate, requireRoles(RoleCode.PLATFORM_ADMIN));

const updateUserRoleSchema = z.object({
  role: z.nativeEnum(RoleCode),
  status: z.nativeEnum(UserStatus).optional(),
});

const updateConfigSchema = z.object({
  key: z.string().min(2).max(120),
  value: z.unknown(),
  description: z.string().optional(),
  isPublic: z.boolean().optional(),
});

router.get('/users', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit } = paginationQuerySchema.parse(req.query);
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          status: true,
          lastLoginAt: true,
          createdAt: true,
          userRoles: { include: { role: { select: { code: true, name: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count(),
    ]);
    sendSuccess(res, users, 200, { pagination: buildPagination(page, limit, total) });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/users/:id/role',
  validateRequest({ body: updateUserRoleSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { role, status } = req.body as z.infer<typeof updateUserRoleSchema>;
      const userId = String(req.params.id);
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user) throw new NotFoundError('User not found');

      const roleRecord = await prisma.role.findUnique({ where: { code: role } });
      if (!roleRecord) throw new NotFoundError('Role not found');

      await prisma.$transaction([
        prisma.userRole.deleteMany({ where: { userId: user.id } }),
        prisma.userRole.create({ data: { userId: user.id, roleId: roleRecord.id } }),
        ...(status ? [prisma.user.update({ where: { id: user.id }, data: { status } })] : []),
      ]);

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: RoleCode.PLATFORM_ADMIN,
        action: 'USER_ROLE_UPDATED',
        resourceType: 'user',
        resourceId: user.id,
        requestId: res.locals.requestId,
        changes: { role, status },
      });

      sendSuccess(res, { userId: user.id, role, status: status ?? user.status });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/roles', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const roles = await prisma.role.findMany({
      include: { rolePermissions: { include: { permission: true } } },
    });
    sendSuccess(res, roles);
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { page, limit } = paginationQuerySchema.parse(req.query);
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        include: { actor: { select: { id: true, email: true, firstName: true, lastName: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.auditLog.count(),
    ]);
    sendSuccess(res, logs, 200, { pagination: buildPagination(page, limit, total) });
  } catch (err) {
    next(err);
  }
});

router.get('/payments', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const payments = await prisma.payment.findMany({
      include: {
        reservation: { select: { id: true, bookingReference: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    sendSuccess(res, payments);
  } catch (err) {
    next(err);
  }
});

router.get('/configs', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const configs = await prisma.systemConfiguration.findMany({ orderBy: { key: 'asc' } });
    sendSuccess(res, configs);
  } catch (err) {
    next(err);
  }
});

router.put(
  '/configs',
  validateRequest({ body: updateConfigSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof updateConfigSchema>;
      const config = await prisma.systemConfiguration.upsert({
        where: { key: body.key },
        update: {
          value: body.value as never,
          description: body.description,
          isPublic: body.isPublic,
          updatedBy: req.user!.id,
        },
        create: {
          key: body.key,
          value: body.value as never,
          description: body.description,
          isPublic: body.isPublic ?? false,
          updatedBy: req.user!.id,
        },
      });
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: RoleCode.PLATFORM_ADMIN,
        action: 'SYSTEM_CONFIG_UPDATED',
        resourceType: 'system_configuration',
        resourceId: config.id,
        requestId: res.locals.requestId,
        changes: { key: body.key },
      });
      sendSuccess(res, config);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/job-failures', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const failures = await prisma.backgroundJobFailure.findMany({
      orderBy: { failedAt: 'desc' },
      take: 50,
    });
    sendSuccess(res, failures);
  } catch (err) {
    next(err);
  }
});

router.get('/system-health', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [db, redis, python, payment, email, maps, pms] = await Promise.all([
      checkDatabaseHealth(),
      checkRedisHealth(),
      pythonServiceClient.healthCheck(),
      paymentAdapter.healthCheck(),
      emailAdapter.healthCheck(),
      mapsAdapter.healthCheck(),
      hotelInventoryAdapter.healthCheck(),
    ]);
    sendSuccess(res, {
      postgres: { healthy: db },
      redis: { healthy: redis },
      pythonService: { healthy: python },
      integrations: { payment, email, maps, pms },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

export const adminRoutes = router;
