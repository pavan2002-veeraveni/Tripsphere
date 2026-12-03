import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { PaymentStatus, RefundStatus, RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { idempotencyMiddleware } from '../../middleware/idempotency';
import { sendCreated, sendSuccess } from '../../common/response';
import { ForbiddenError, NotFoundError } from '../../common/errors';
import { cancelReservationAndProcessRefund } from '../cancellations/cancellations.service';
import { paymentAdapter } from '../../integrations/payment.adapter';

const router = Router();

const createRefundSchema = z.object({
  reservationId: z.string().uuid(),
  reason: z.string().min(3).max(500),
});

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isStaff = req.user!.roles.some(
      (r) => r === RoleCode.BOOKING_SUPPORT || r === RoleCode.PLATFORM_ADMIN
    );
    const refunds = await prisma.refund.findMany({
      where: isStaff ? undefined : { reservation: { userId: req.user!.id } },
      include: {
        reservation: { select: { id: true, bookingReference: true, status: true, property: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    sendSuccess(res, refunds);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  idempotencyMiddleware('create-refund'),
  validateRequest({ body: createRefundSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.reservation.findUnique({
        where: { id: req.body.reservationId },
        include: { refunds: true, payments: { where: { status: PaymentStatus.SUCCEEDED } } },
      });
      if (!existing) throw new NotFoundError('Reservation not found');

      const result = await cancelReservationAndProcessRefund({
        reservationId: existing.id,
        actor: req.user!,
        reason: req.body.reason,
        requestId: res.locals.requestId,
        ipAddress: req.ip,
      });
      sendCreated(res, result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const refund = await prisma.refund.findUnique({
      where: { id: String(req.params.id) },
      include: {
        reservation: {
          select: {
            id: true,
            userId: true,
            bookingReference: true,
            status: true,
            property: { select: { id: true, name: true } },
          },
        },
        payment: true,
      },
    });
    if (!refund) throw new NotFoundError('Refund not found');

    const isStaff = req.user!.roles.some(
      (r) => r === RoleCode.BOOKING_SUPPORT || r === RoleCode.PLATFORM_ADMIN
    );
    if (refund.reservation.userId !== req.user!.id && !isStaff) {
      throw new ForbiddenError('Cannot access another traveler refund');
    }
    sendSuccess(res, refund);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:id/retry',
  authenticate,
  requireRoles(RoleCode.BOOKING_SUPPORT, RoleCode.PLATFORM_ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const refund = await prisma.refund.findUnique({
        where: { id: String(req.params.id) },
        include: { payment: true },
      });
      if (!refund) throw new NotFoundError('Refund not found');
      const outcome = await paymentAdapter.processRefund({
        providerReference: refund.payment.providerReference ?? '',
        amount: refund.refundableAmount.toString(),
        currency: refund.currency,
        reason: refund.reason,
      });
      const updated = await prisma.refund.update({
        where: { id: refund.id },
        data: {
          status: outcome.status === 'SUCCEEDED' ? RefundStatus.SUCCEEDED : RefundStatus.FAILED,
          providerRefundId: outcome.providerRefundId,
          processedAt: outcome.processedAt,
        },
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

export const refundsRoutes = router;
