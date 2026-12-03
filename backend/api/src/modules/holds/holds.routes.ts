import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { HoldStatus, RoleCode } from '@prisma/client';
import { authenticate } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { idempotencyMiddleware } from '../../middleware/idempotency';
import { sendCreated, sendSuccess } from '../../common/response';
import { createInventoryHold, getHoldById, releaseHold } from './holds.service';

const router = Router();

const createHoldSchema = z.object({
  propertyId: z.string().uuid(),
  roomTypeId: z.string().uuid(),
  ratePlanId: z.string().uuid(),
  checkInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  roomsCount: z.number().int().min(1).max(10).default(1),
  guestsCount: z.number().int().min(1).max(20).default(2),
});

router.post(
  '/',
  authenticate,
  idempotencyMiddleware('create-hold'),
  validateRequest({ body: createHoldSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await createInventoryHold({
        ...req.body,
        userId: req.user!.id,
        idempotencyKey: req.header('idempotency-key'),
      });
      sendCreated(res, result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isPrivileged = req.user!.roles.some(
      (r) => r === RoleCode.BOOKING_SUPPORT || r === RoleCode.PLATFORM_ADMIN
    );
    const hold = await getHoldById(String(req.params.id), req.user!.id, isPrivileged);
    sendSuccess(res, hold);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isPrivileged = req.user!.roles.some(
      (r) => r === RoleCode.BOOKING_SUPPORT || r === RoleCode.PLATFORM_ADMIN
    );
    const released = await releaseHold(String(req.params.id), HoldStatus.RELEASED, req.user!.id, isPrivileged);
    sendSuccess(res, released);
  } catch (err) {
    next(err);
  }
});

export const holdsRoutes = router;
