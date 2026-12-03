import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { CancellationPolicyType, RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate, assertPropertyAccess, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { sendCreated, sendSuccess } from '../../common/response';
import { NotFoundError } from '../../common/errors';
import { parseCalendarDate } from '../../utils/dates';
import { recordAuditLog } from '../audit-logs/audit.service';

const router = Router();

const createRatePlanSchema = z.object({
  roomTypeId: z.string().uuid(),
  cancellationPolicyId: z.string().uuid(),
  code: z.string().min(2).max(60).toUpperCase(),
  name: z.string().min(2).max(150),
  description: z.string().optional(),
  mealPlan: z.string().default('ROOM_ONLY'),
  baseRateModifier: z.number().min(0.1).max(5).default(1),
  discountPercent: z.number().min(0).max(90).default(0),
  minNights: z.number().int().min(1).max(30).default(1),
  maxNights: z.number().int().min(1).max(30).default(30),
  isRefundable: z.boolean().default(true),
});

const updateRatePlanSchema = z.object({
  name: z.string().min(2).max(150).optional(),
  description: z.string().optional(),
  baseRateModifier: z.number().min(0.1).max(5).optional(),
  discountPercent: z.number().min(0).max(90).optional(),
  isRefundable: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

const createSeasonalRateSchema = z.object({
  name: z.string().min(2).max(120),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  multiplier: z.number().min(0.2).max(5).default(1),
  flatAdjustment: z.number().min(-500).max(2000).default(0),
  priority: z.number().int().min(1).max(100).default(10),
});

const createPolicySchema = z.object({
  propertyId: z.string().uuid(),
  name: z.string().min(2).max(120),
  policyType: z.nativeEnum(CancellationPolicyType),
  freeCancelHours: z.number().int().min(0).max(720),
  penaltyPercent: z.number().min(0).max(100),
  fixedPenaltyAmount: z.number().min(0).default(0),
  description: z.string().min(5),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const roomTypeId = req.query.roomTypeId as string | undefined;
    const propertyId = req.query.propertyId as string | undefined;
    const plans = await prisma.ratePlan.findMany({
      where: {
        ...(roomTypeId ? { roomTypeId } : {}),
        ...(propertyId ? { roomType: { propertyId } } : {}),
      },
      include: {
        roomType: { select: { id: true, name: true, propertyId: true, basePrice: true } },
        cancellationPolicy: true,
        seasonalRates: { orderBy: { startDate: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
    sendSuccess(res, plans);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  validateRequest({ body: createRatePlanSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof createRatePlanSchema>;
      const room = await prisma.roomType.findUnique({ where: { id: body.roomTypeId } });
      if (!room) throw new NotFoundError('Room type not found');
      await assertPropertyAccess(req.user!, room.propertyId);

      const created = await prisma.ratePlan.create({
        data: body,
        include: { cancellationPolicy: true, seasonalRates: true },
      });
      sendCreated(res, created);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  validateRequest({ body: updateRatePlanSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.ratePlan.findUnique({
        where: { id: String(req.params.id) },
        include: { roomType: true },
      });
      if (!existing) throw new NotFoundError('Rate plan not found');
      await assertPropertyAccess(req.user!, existing.roomType.propertyId);

      const updated = await prisma.ratePlan.update({
        where: { id: existing.id },
        data: req.body,
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/seasonal-rates',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  validateRequest({ body: createSeasonalRateSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const plan = await prisma.ratePlan.findUnique({
        where: { id: String(req.params.id) },
        include: { roomType: true },
      });
      if (!plan) throw new NotFoundError('Rate plan not found');
      await assertPropertyAccess(req.user!, plan.roomType.propertyId);

      const body = req.body as z.infer<typeof createSeasonalRateSchema>;
      const created = await prisma.seasonalRate.create({
        data: {
          ratePlanId: plan.id,
          name: body.name,
          startDate: parseCalendarDate(body.startDate),
          endDate: parseCalendarDate(body.endDate),
          multiplier: body.multiplier,
          flatAdjustment: body.flatAdjustment,
          priority: body.priority,
        },
      });
      sendCreated(res, created);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/cancellation-policies',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  validateRequest({ body: createPolicySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof createPolicySchema>;
      await assertPropertyAccess(req.user!, body.propertyId);
      const policy = await prisma.cancellationPolicy.create({ data: body });
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.roles[0],
        action: 'CANCELLATION_POLICY_CREATED',
        resourceType: 'cancellation_policy',
        resourceId: policy.id,
        requestId: res.locals.requestId,
      });
      sendCreated(res, policy);
    } catch (err) {
      next(err);
    }
  }
);

export const ratePlansRoutes = router;
