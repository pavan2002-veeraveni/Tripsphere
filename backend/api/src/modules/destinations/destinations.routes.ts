import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { sendSuccess } from '../../common/response';
import { NotFoundError } from '../../common/errors';
import { validateRequest } from '../../middleware/validate';
import { pythonServiceClient } from '../../integrations/python.client';

const router = Router();

const listDestSchema = z.object({
  q: z.string().optional(),
  featured: z.coerce.boolean().optional(),
});

router.get(
  '/',
  validateRequest({ query: listDestSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { q, featured } = req.query as { q?: string; featured?: boolean };
      const destinations = await prisma.destination.findMany({
        where: {
          ...(featured !== undefined ? { isFeatured: featured } : {}),
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { country: { contains: q, mode: 'insensitive' } },
                  { region: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: [{ popularity: 'desc' }, { name: 'asc' }],
        include: {
          _count: { select: { properties: true } },
        },
      });
      sendSuccess(res, destinations);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idOrSlug = String(req.params.id);
    const isUuid = /^[0-9a-f-]{36}$/i.test(idOrSlug);
    const destination = await prisma.destination.findFirst({
      where: isUuid ? { id: idOrSlug } : { slug: idOrSlug },
      include: {
        properties: {
          where: { status: 'ACTIVE' },
          include: {
            images: { orderBy: { sortOrder: 'asc' }, take: 3 },
            roomTypes: { where: { isActive: true }, select: { basePrice: true } },
          },
        },
      },
    });
    if (!destination) throw new NotFoundError('Destination not found');

    const analytics = await pythonServiceClient.getDestinationAnalytics({
      destinationId: destination.id,
      name: destination.name,
      propertyCount: destination.properties.length,
    });

    sendSuccess(res, { ...destination, analytics });
  } catch (err) {
    next(err);
  }
});

export const destinationsRoutes = router;
