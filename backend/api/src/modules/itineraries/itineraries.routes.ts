import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { sendCreated, sendSuccess } from '../../common/response';
import { ForbiddenError, NotFoundError } from '../../common/errors';
import { parseCalendarDate } from '../../utils/dates';

const router = Router();

const createItinerarySchema = z.object({
  title: z.string().min(2).max(180),
  destination: z.string().max(150).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().max(2000).optional(),
});

router.get('/', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const itineraries = await prisma.itinerary.findMany({
      where: { userId: req.user!.id },
      include: {
        reservations: {
          include: {
            property: { select: { id: true, name: true, slug: true, address: true } },
            rooms: { include: { roomType: { select: { name: true } } } },
          },
          orderBy: { checkInDate: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    sendSuccess(res, itineraries);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const itinerary = await prisma.itinerary.findUnique({
      where: { id: String(req.params.id) },
      include: {
        reservations: {
          include: {
            property: { include: { address: true, images: { take: 1 } } },
            rooms: { include: { roomType: true, ratePlan: true } },
            payments: true,
          },
          orderBy: { checkInDate: 'asc' },
        },
      },
    });
    if (!itinerary) throw new NotFoundError('Itinerary not found');
    const isStaff = req.user!.roles.some(
      (r) => r === RoleCode.BOOKING_SUPPORT || r === RoleCode.PLATFORM_ADMIN
    );
    if (itinerary.userId !== req.user!.id && !isStaff) {
      throw new ForbiddenError('You cannot view another traveler itinerary');
    }
    sendSuccess(res, itinerary);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  validateRequest({ body: createItinerarySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof createItinerarySchema>;
      const created = await prisma.itinerary.create({
        data: {
          userId: req.user!.id,
          title: body.title,
          destination: body.destination ?? null,
          startDate: body.startDate ? parseCalendarDate(body.startDate) : null,
          endDate: body.endDate ? parseCalendarDate(body.endDate) : null,
          notes: body.notes ?? null,
        },
      });
      sendCreated(res, created);
    } catch (err) {
      next(err);
    }
  }
);

export const itinerariesRoutes = router;
