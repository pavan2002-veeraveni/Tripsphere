import { Router, Request, Response, NextFunction } from 'express';
import { RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate, requireRoles } from '../../middleware/auth';
import { buildPagination, paginationQuerySchema } from '../../common/pagination';
import { sendSuccess } from '../../common/response';

const router = Router();

router.get(
  '/',
  authenticate,
  requireRoles(RoleCode.PLATFORM_ADMIN, RoleCode.BOOKING_SUPPORT),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page, limit } = paginationQuerySchema.parse(req.query);
      const action = req.query.action as string | undefined;
      const resourceType = req.query.resourceType as string | undefined;

      const where = {
        ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
        ...(resourceType ? { resourceType } : {}),
      };

      const [logs, total] = await Promise.all([
        prisma.auditLog.findMany({
          where,
          include: {
            actor: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.auditLog.count({ where }),
      ]);

      sendSuccess(res, logs, 200, { pagination: buildPagination(page, limit, total) });
    } catch (err) {
      next(err);
    }
  }
);

export const auditLogsRoutes = router;
