import { Router, Request, Response, NextFunction } from 'express';
import { RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate, requireRoles } from '../../middleware/auth';
import { sendSuccess } from '../../common/response';

const router = Router();

router.get(
  '/',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.BOOKING_SUPPORT, RoleCode.PLATFORM_ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = (req.query.q as string | undefined)?.trim();
      const isManagerOnly =
        req.user!.roles.includes(RoleCode.PROPERTY_MANAGER) &&
        !req.user!.roles.includes(RoleCode.PLATFORM_ADMIN) &&
        !req.user!.roles.includes(RoleCode.BOOKING_SUPPORT);

      const searchFilter = q
        ? {
            OR: [
              { email: { contains: q, mode: 'insensitive' as const } },
              { firstName: { contains: q, mode: 'insensitive' as const } },
              { lastName: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {};

      const managerScopeFilter = isManagerOnly
        ? {
            reservations: {
              some: {
                reservation: {
                  property: {
                    staff: { some: { userId: req.user!.id } },
                  },
                },
              },
            },
          }
        : {};

      const guests = await prisma.guest.findMany({
        where: {
          ...searchFilter,
          ...managerScopeFilter,
        },
        include: {
          reservations: {
            where: isManagerOnly
              ? {
                  reservation: {
                    property: { staff: { some: { userId: req.user!.id } } },
                  },
                }
              : undefined,
            include: {
              reservation: {
                select: {
                  id: true,
                  bookingReference: true,
                  status: true,
                  checkInDate: true,
                  checkOutDate: true,
                  property: { select: { id: true, name: true } },
                },
              },
            },
          },
        },
        take: 50,
        orderBy: { createdAt: 'desc' },
      });
      sendSuccess(res, guests);
    } catch (err) {
      next(err);
    }
  }
);

export const guestsRoutes = router;
