import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { RoleCode } from '@prisma/client';
import { authenticate } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { idempotencyMiddleware } from '../../middleware/idempotency';
import { sendCreated, sendSuccess } from '../../common/response';
import {
  createPaymentIntentForReservation,
  processPaymentWebhook,
  verifyAndSettlePayment,
} from './payments.service';

const router = Router();

const createIntentSchema = z.object({
  reservationId: z.string().uuid(),
});

const verifyPaymentSchema = z.object({
  simulateOutcome: z.enum(['SUCCEEDED', 'FAILED', 'TIMED_OUT']).optional(),
  paymentMethodToken: z.string().max(120).optional(),
});

const webhookSchema = z.object({
  eventId: z.string().min(4).max(128),
  eventType: z.enum(['payment.succeeded', 'payment.failed']),
  providerIntentId: z.string().min(4).max(128),
});

router.post(
  '/payments/intents',
  authenticate,
  idempotencyMiddleware('create-payment-intent'),
  validateRequest({ body: createIntentSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await createPaymentIntentForReservation({
        reservationId: req.body.reservationId,
        userId: req.user!.id,
        userEmail: req.user!.email,
        idempotencyKey: req.header('idempotency-key'),
      });
      sendCreated(res, result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/payments/:id/verify',
  authenticate,
  validateRequest({ body: verifyPaymentSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isPrivileged = req.user!.roles.some(
        (r) => r === RoleCode.BOOKING_SUPPORT || r === RoleCode.PLATFORM_ADMIN
      );
      const result = await verifyAndSettlePayment({
        paymentId: String(req.params.id),
        userId: req.user!.id,
        isPrivileged,
        simulateOutcome: req.body.simulateOutcome,
        paymentMethodToken: req.body.paymentMethodToken,
        requestId: res.locals.requestId,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/webhooks/payments',
  validateRequest({ body: webhookSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const signature =
        req.header('x-webhook-signature') ?? req.header('x-sandbox-signature') ?? '';
      const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body);
      const result = await processPaymentWebhook({
        rawBody,
        signature,
        payload: req.body,
        requestId: res.locals.requestId,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

export const paymentsRoutes = router;
