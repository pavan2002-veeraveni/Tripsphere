import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate, assertPropertyAccess, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { sendSuccess } from '../../common/response';
import { BadRequestError, NotFoundError } from '../../common/errors';
import { enumerateStayNights, parseCalendarDate } from '../../utils/dates';
import { recordAuditLog } from '../audit-logs/audit.service';

const router = Router();

const queryInventorySchema = z.object({
  roomTypeId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const patchInventorySchema = z.object({
  roomTypeId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  totalUnits: z.number().int().min(0).max(500).optional(),
  blockedUnits: z.number().int().min(0).max(500).optional(),
  overridePrice: z.number().positive().nullable().optional(),
  isClosed: z.boolean().optional(),
});

router.get(
  '/',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.BOOKING_SUPPORT, RoleCode.PLATFORM_ADMIN),
  validateRequest({ query: queryInventorySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { roomTypeId, startDate, endDate } = req.query as z.infer<typeof queryInventorySchema>;
      const room = await prisma.roomType.findUnique({ where: { id: roomTypeId } });
      if (!room) throw new NotFoundError('Room type not found');

      if (req.user!.roles.includes(RoleCode.PROPERTY_MANAGER)) {
        await assertPropertyAccess(req.user!, room.propertyId);
      }

      const start = parseCalendarDate(startDate);
      const end = parseCalendarDate(endDate);
      if (end < start) throw new BadRequestError('endDate must be >= startDate');

      const records = await prisma.roomInventory.findMany({
        where: { roomTypeId, date: { gte: start, lte: end } },
        orderBy: { date: 'asc' },
      });

      const enriched = records.map((r) => ({
        ...r,
        availableUnits: Math.max(0, r.totalUnits - r.reservedUnits - r.heldUnits - r.blockedUnits),
      }));

      sendSuccess(res, enriched);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  validateRequest({ body: patchInventorySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof patchInventorySchema>;
      const room = await prisma.roomType.findUnique({ where: { id: body.roomTypeId } });
      if (!room) throw new NotFoundError('Room type not found');
      await assertPropertyAccess(req.user!, room.propertyId);

      // Build inclusive day list [startDate, endDate]
      const start = parseCalendarDate(body.startDate);
      const end = parseCalendarDate(body.endDate);
      if (end < start) throw new BadRequestError('endDate must be >= startDate');
      const nextDayAfterEnd = new Date(end.getTime());
      nextDayAfterEnd.setUTCDate(nextDayAfterEnd.getUTCDate() + 1);
      const dates = enumerateStayNights(body.startDate, nextDayAfterEnd.toISOString().slice(0, 10));

      const updated = await prisma.$transaction(async (tx) => {
        const results = [];
        for (const dt of dates) {
          const existing = await tx.roomInventory.findUnique({
            where: { roomTypeId_date: { roomTypeId: body.roomTypeId, date: dt } },
          });

          const nextTotal = body.totalUnits ?? existing?.totalUnits ?? room.totalRooms;
          const nextBlocked = body.blockedUnits ?? existing?.blockedUnits ?? 0;
          const committed = (existing?.reservedUnits ?? 0) + (existing?.heldUnits ?? 0) + nextBlocked;

          if (nextTotal < committed) {
            throw new BadRequestError(
              `Cannot set totalUnits (${nextTotal}) below committed units (${committed}) on ${dt.toISOString().slice(0, 10)}`
            );
          }

          const row = await tx.roomInventory.upsert({
            where: { roomTypeId_date: { roomTypeId: body.roomTypeId, date: dt } },
            update: {
              ...(body.totalUnits !== undefined ? { totalUnits: body.totalUnits } : {}),
              ...(body.blockedUnits !== undefined ? { blockedUnits: body.blockedUnits } : {}),
              ...(body.overridePrice !== undefined ? { overridePrice: body.overridePrice } : {}),
              ...(body.isClosed !== undefined ? { isClosed: body.isClosed } : {}),
            },
            create: {
              roomTypeId: body.roomTypeId,
              date: dt,
              totalUnits: nextTotal,
              blockedUnits: nextBlocked,
              overridePrice: body.overridePrice ?? null,
              isClosed: body.isClosed ?? false,
            },
          });
          results.push(row);
        }
        return results;
      });

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.roles[0],
        action: 'INVENTORY_UPDATED',
        resourceType: 'room_inventory',
        resourceId: body.roomTypeId,
        requestId: res.locals.requestId,
        changes: body,
      });

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

export const inventoryRoutes = router;
