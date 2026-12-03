import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate, assertPropertyAccess, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { sendCreated, sendSuccess } from '../../common/response';
import { NotFoundError } from '../../common/errors';
import { recordAuditLog } from '../audit-logs/audit.service';

const router = Router();

const createRoomSchema = z.object({
  propertyId: z.string().uuid(),
  code: z.string().min(2).max(60).toUpperCase(),
  name: z.string().min(2).max(150),
  description: z.string().min(10),
  maxAdults: z.number().int().min(1).max(10).default(2),
  maxChildren: z.number().int().min(0).max(10).default(1),
  maxGuests: z.number().int().min(1).max(12).default(2),
  bedConfiguration: z.string().min(3).max(120),
  sizeSqm: z.number().int().min(8).max(500).default(28),
  basePrice: z.number().positive(),
  totalRooms: z.number().int().min(1).max(500).default(5),
  amenityCodes: z.array(z.string()).default([]),
});

const updateRoomSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  description: z.string().min(10).optional(),
  maxAdults: z.number().int().min(1).max(10).optional(),
  maxChildren: z.number().int().min(0).max(10).optional(),
  maxGuests: z.number().int().min(1).max(12).optional(),
  bedConfiguration: z.string().min(3).max(120).optional(),
  basePrice: z.number().positive().optional(),
  totalRooms: z.number().int().min(1).max(500).optional(),
  isActive: z.boolean().optional(),
});

router.get('/properties/:id/rooms', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rooms = await prisma.roomType.findMany({
      where: { propertyId: String(req.params.id), isActive: true },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        amenities: { include: { amenity: true } },
        ratePlans: {
          where: { isActive: true },
          include: { cancellationPolicy: true, seasonalRates: { where: { isActive: true } } },
        },
      },
      orderBy: { basePrice: 'asc' },
    });
    sendSuccess(res, rooms);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/rooms',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  validateRequest({ body: createRoomSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof createRoomSchema>;
      await assertPropertyAccess(req.user!, body.propertyId);

      const created = await prisma.$transaction(async (tx) => {
        const room = await tx.roomType.create({
          data: {
            propertyId: body.propertyId,
            code: body.code,
            name: body.name,
            description: body.description,
            maxAdults: body.maxAdults,
            maxChildren: body.maxChildren,
            maxGuests: body.maxGuests,
            bedConfiguration: body.bedConfiguration,
            sizeSqm: body.sizeSqm,
            basePrice: body.basePrice,
            totalRooms: body.totalRooms,
          },
        });

        // Seed 60 days of initial room inventory
        const today = new Date();
        const rows = [];
        for (let i = 0; i < 60; i++) {
          const dt = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + i));
          rows.push({
            roomTypeId: room.id,
            date: dt,
            totalUnits: body.totalRooms,
          });
        }
        await tx.roomInventory.createMany({ data: rows });

        const defaultPolicy = await tx.cancellationPolicy.findFirst({
          where: { propertyId: body.propertyId },
          orderBy: { isDefault: 'desc' },
        });
        if (defaultPolicy) {
          await tx.ratePlan.create({
            data: {
              roomTypeId: room.id,
              cancellationPolicyId: defaultPolicy.id,
              code: 'STD-FLEX',
              name: 'Standard Flexible Rate',
              baseRateModifier: 1.0,
              isRefundable: true,
            },
          });
        }
        return room;
      });

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.roles[0],
        action: 'ROOM_TYPE_CREATED',
        resourceType: 'room_type',
        resourceId: created.id,
        requestId: res.locals.requestId,
      });

      sendCreated(res, created);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/rooms/:id',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  validateRequest({ body: updateRoomSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.roomType.findUnique({ where: { id: String(req.params.id) } });
      if (!existing) throw new NotFoundError('Room type not found');
      await assertPropertyAccess(req.user!, existing.propertyId);

      const updated = await prisma.roomType.update({
        where: { id: existing.id },
        data: req.body,
      });

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.roles[0],
        action: 'ROOM_TYPE_UPDATED',
        resourceType: 'room_type',
        resourceId: updated.id,
        requestId: res.locals.requestId,
        changes: req.body,
      });

      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

export const roomsRoutes = router;
