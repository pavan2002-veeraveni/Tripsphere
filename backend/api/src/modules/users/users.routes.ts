import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { authenticate } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { sendSuccess } from '../../common/response';

const router = Router();

const updateProfileSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  phone: z.string().max(40).nullable().optional(),
  preferredCurrency: z.string().length(3).toUpperCase().optional(),
});

router.get('/me', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        preferredCurrency: true,
        status: true,
        createdAt: true,
        userRoles: { include: { role: { select: { code: true, name: true } } } },
      },
    });
    sendSuccess(res, user);
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/me',
  authenticate,
  validateRequest({ body: updateProfileSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const updated = await prisma.user.update({
        where: { id: req.user!.id },
        data: req.body,
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          preferredCurrency: true,
          status: true,
        },
      });
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

export const usersRoutes = router;
