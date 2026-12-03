import { Router, Request, Response, NextFunction } from 'express';
import { PaymentStatus, ReservationStatus, RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate, requireRoles } from '../../middleware/auth';
import { sendSuccess } from '../../common/response';
import { pythonServiceClient } from '../../integrations/python.client';

const router = Router();

router.get(
  '/overview',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.BOOKING_SUPPORT, RoleCode.PLATFORM_ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isManagerOnly =
        req.user!.roles.includes(RoleCode.PROPERTY_MANAGER) &&
        !req.user!.roles.includes(RoleCode.PLATFORM_ADMIN);

      const propertyFilter = isManagerOnly
        ? { staff: { some: { userId: req.user!.id } } }
        : undefined;

      const reservationFilter = isManagerOnly
        ? { property: { staff: { some: { userId: req.user!.id } } } }
        : undefined;

      const [
        totalProperties,
        totalReservations,
        confirmedCount,
        cancelledCount,
        revenueAgg,
        activeHolds,
        recentReservations,
        inventorySample,
      ] = await Promise.all([
        prisma.property.count({ where: propertyFilter }),
        prisma.reservation.count({ where: reservationFilter }),
        prisma.reservation.count({
          where: { ...reservationFilter, status: ReservationStatus.CONFIRMED },
        }),
        prisma.reservation.count({
          where: {
            ...reservationFilter,
            status: {
              in: [
                ReservationStatus.CANCELLED,
                ReservationStatus.REFUNDED,
                ReservationStatus.PARTIALLY_REFUNDED,
              ],
            },
          },
        }),
        prisma.payment.aggregate({
          _sum: { amount: true },
          where: {
            status: PaymentStatus.SUCCEEDED,
            ...(reservationFilter ? { reservation: reservationFilter } : {}),
          },
        }),
        prisma.inventoryHold.count({
          where: {
            status: 'ACTIVE',
            expiresAt: { gt: new Date() },
            ...(propertyFilter ? { property: propertyFilter } : {}),
          },
        }),
        prisma.reservation.findMany({
          where: reservationFilter,
          select: {
            id: true,
            status: true,
            totalAmount: true,
            createdAt: true,
            property: { select: { name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
        prisma.roomInventory.aggregate({
          _sum: { totalUnits: true, reservedUnits: true, heldUnits: true },
          where: propertyFilter ? { roomType: { property: propertyFilter } } : undefined,
        }),
      ]);

      const totalUnits = inventorySample._sum.totalUnits ?? 0;
      const reservedUnits = inventorySample._sum.reservedUnits ?? 0;
      const occupancyRate = totalUnits > 0 ? Number(((reservedUnits / totalUnits) * 100).toFixed(2)) : 0;

      const dailyRevenueMap = new Map<string, number>();
      for (const r of recentReservations) {
        const day = r.createdAt.toISOString().slice(0, 10);
        dailyRevenueMap.set(day, (dailyRevenueMap.get(day) ?? 0) + Number(r.totalAmount));
      }

      const revenueSeries = Array.from(dailyRevenueMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, revenue]) => ({ date, revenue: Number(revenue.toFixed(2)) }));

      const pythonAnalytics = await pythonServiceClient.getDestinationAnalytics({
        totalProperties,
        totalReservations,
        occupancyRate,
      });

      sendSuccess(res, {
        kpis: {
          totalProperties,
          totalReservations,
          confirmedReservations: confirmedCount,
          cancelledReservations: cancelledCount,
          activeHolds,
          grossRevenue: Number(revenueAgg._sum.amount ?? 0).toFixed(2),
          occupancyRatePercent: occupancyRate,
        },
        revenueSeries,
        pythonInsights: pythonAnalytics,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/recommendations', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const properties = await prisma.property.findMany({
      where: { status: 'ACTIVE' },
      include: {
        destination: true,
        images: { take: 1, orderBy: { sortOrder: 'asc' } },
        roomTypes: { where: { isActive: true }, orderBy: { basePrice: 'asc' }, take: 1 },
      },
      take: 10,
    });

    const scored = await pythonServiceClient.getRecommendations({
      properties: properties.map((p) => ({
        propertyId: p.id,
        name: p.name,
        destination: p.destination.name,
        guestRating: Number(p.guestRating),
        starRating: p.starRating,
        reviewCount: p.reviewCount,
        startingPrice: p.roomTypes[0] ? Number(p.roomTypes[0].basePrice) : 250,
      })),
    });

    sendSuccess(res, { properties, recommendations: scored?.recommendations ?? [] });
  } catch (err) {
    next(err);
  }
});

export const analyticsRoutes = router;
