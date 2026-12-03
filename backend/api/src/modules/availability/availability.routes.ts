import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validateRequest } from '../../middleware/validate';
import { sendSuccess } from '../../common/response';
import { checkPropertyAvailability } from './availability.service';

const router = Router();

const availabilityQuerySchema = z.object({
  propertyId: z.string().uuid(),
  checkInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  roomsCount: z.coerce.number().int().min(1).max(10).default(1),
  guestsCount: z.coerce.number().int().min(1).max(20).default(2),
});

router.get(
  '/',
  validateRequest({ query: availabilityQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = req.query as unknown as z.infer<typeof availabilityQuerySchema>;
      const result = await checkPropertyAvailability(q);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

export const availabilityRoutes = router;
