import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { ReservationStatus, RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { idempotencyMiddleware } from '../../middleware/idempotency';
import { buildPagination, paginationQuerySchema } from '../../common/pagination';
import { sendCreated, sendSuccess } from '../../common/response';
import {
  confirmReservationWithVerifiedPayment,
  createReservationFromHold,
  getAuthorizedReservation,
} from './reservations.service';
import { cancelReservationAndProcessRefund } from '../cancellations/cancellations.service';
import { ForbiddenError } from '../../common/errors';

const router = Router();

const createReservationSchema = z.object({
  holdId: z.string().uuid(),
  itineraryId: z.string().uuid().optional(),
  specialRequests: z.string().max(1000).optional(),
  primaryGuest: z.object({
    firstName: z.string().min(1).max(100),
    lastName: z.string().min(1).max(100),
    email: z.string().email(),
    phone: z.string().max(40).optional(),
    nationality: z.string().max(80).optional(),
  }),
});

const listReservationsSchema = paginationQuerySchema.extend({
  status: z.nativeEnum(ReservationStatus).optional(),
  propertyId: z.string().uuid().optional(),
  q: z.string().optional(),
  scope: z.enum(['mine', 'managed', 'all']).default('mine'),
});

const cancelReservationSchema = z.object({
  reason: z.string().min(3).max(500).default('Traveler requested cancellation'),
});

router.post(
  '/',
  authenticate,
  idempotencyMiddleware('create-reservation'),
  validateRequest({ body: createReservationSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const created = await createReservationFromHold(
        { ...req.body, userId: req.user!.id },
        { requestId: res.locals.requestId, ipAddress: req.ip }
      );
      sendCreated(res, created);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/',
  authenticate,
  validateRequest({ query: listReservationsSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = req.query as unknown as z.infer<typeof listReservationsSchema>;
      const where: Record<string, unknown> = {};

      if (q.scope === 'all') {
        if (
          !req.user!.roles.includes(RoleCode.BOOKING_SUPPORT) &&
          !req.user!.roles.includes(RoleCode.PLATFORM_ADMIN)
        ) {
          throw new ForbiddenError('Support or Admin role required to list all reservations');
        }
      } else if (q.scope === 'managed') {
        if (
          !req.user!.roles.includes(RoleCode.PROPERTY_MANAGER) &&
          !req.user!.roles.includes(RoleCode.PLATFORM_ADMIN)
        ) {
          throw new ForbiddenError('Property manager role required');
        }
        if (!req.user!.roles.includes(RoleCode.PLATFORM_ADMIN)) {
          where.property = { staff: { some: { userId: req.user!.id } } };
        }
      } else {
        where.userId = req.user!.id;
      }

      if (q.status) where.status = q.status;
      if (q.propertyId) where.propertyId = q.propertyId;
      if (q.q) {
        where.OR = [
          { bookingReference: { contains: q.q, mode: 'insensitive' } },
          { property: { name: { contains: q.q, mode: 'insensitive' } } },
          { user: { email: { contains: q.q, mode: 'insensitive' } } },
        ];
      }

      const [items, total] = await Promise.all([
        prisma.reservation.findMany({
          where: where as never,
          include: {
            property: { select: { id: true, name: true, slug: true, timezone: true } },
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
            rooms: { include: { roomType: { select: { id: true, name: true } } } },
            payments: { select: { id: true, status: true, amount: true, currency: true } },
            refunds: { select: { id: true, status: true, refundableAmount: true, cancellationFee: true } },
          },
          orderBy: { createdAt: 'desc' },
          skip: (q.page - 1) * q.limit,
          take: q.limit,
        }),
        prisma.reservation.count({ where: where as never }),
      ]);

      sendSuccess(res, items, 200, { pagination: buildPagination(q.page, q.limit, total) });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const reservation = await getAuthorizedReservation(String(req.params.id), req.user!);
    sendSuccess(res, reservation);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/confirm',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await getAuthorizedReservation(String(req.params.id), req.user!);
      const confirmed = await confirmReservationWithVerifiedPayment(existing.id, req.user!.id);
      sendSuccess(res, confirmed);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/cancel',
  authenticate,
  idempotencyMiddleware('cancel-reservation'),
  validateRequest({ body: cancelReservationSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await cancelReservationAndProcessRefund({
        reservationId: String(req.params.id),
        actor: req.user!,
        reason: req.body.reason,
        requestId: res.locals.requestId,
        ipAddress: req.ip,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

export const reservationsRoutes = router;
