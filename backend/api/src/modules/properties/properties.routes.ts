import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { PropertyStatus, PropertyType, RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import { authenticate, assertPropertyAccess, optionalAuthenticate, requireRoles } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { buildPagination, paginationQuerySchema } from '../../common/pagination';
import { sendCreated, sendSuccess } from '../../common/response';
import { NotFoundError } from '../../common/errors';
import { recordAuditLog } from '../audit-logs/audit.service';
import { pythonServiceClient } from '../../integrations/python.client';
import { mapsAdapter } from '../../integrations/maps.adapter';
import { getRedisClient, invalidateSearchCache, isRedisAvailable } from '../../config/redis';

const router = Router();

const searchPropertiesSchema = paginationQuerySchema.extend({
  destination: z.string().optional(),
  q: z.string().optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  starRating: z.coerce.number().int().min(1).max(5).optional(),
  amenity: z.string().optional(),
  propertyType: z.nativeEnum(PropertyType).optional(),
  guests: z.coerce.number().int().min(1).max(12).optional(),
  checkInDate: z.string().optional(),
  checkOutDate: z.string().optional(),
  sortBy: z.enum(['recommended', 'price_asc', 'price_desc', 'rating']).default('recommended'),
  mine: z.coerce.boolean().optional(),
});

const createPropertySchema = z.object({
  destinationId: z.string().uuid(),
  name: z.string().min(3).max(200),
  slug: z.string().min(3).max(160).regex(/^[a-z0-9-]+$/).optional(),
  propertyType: z.nativeEnum(PropertyType).default(PropertyType.HOTEL),
  starRating: z.number().int().min(1).max(5).default(4),
  description: z.string().min(20),
  shortSummary: z.string().min(10).max(400),
  timezone: z.string().default('UTC'),
  currency: z.string().length(3).default('USD'),
  taxRatePercent: z.number().min(0).max(50).default(12),
  serviceFeePercent: z.number().min(0).max(30).default(5),
  address: z.object({
    line1: z.string().min(3),
    city: z.string().min(2),
    state: z.string().optional(),
    postalCode: z.string().optional(),
    country: z.string().min(2),
  }),
  amenityCodes: z.array(z.string()).default([]),
  imageUrls: z.array(z.string().url()).default([]),
});

const updatePropertySchema = z.object({
  name: z.string().min(3).max(200).optional(),
  starRating: z.number().int().min(1).max(5).optional(),
  description: z.string().min(20).optional(),
  shortSummary: z.string().min(10).max(400).optional(),
  status: z.nativeEnum(PropertyStatus).optional(),
  taxRatePercent: z.number().min(0).max(50).optional(),
  serviceFeePercent: z.number().min(0).max(30).optional(),
  checkInTime: z.string().optional(),
  checkOutTime: z.string().optional(),
});

router.get(
  '/',
  optionalAuthenticate,
  validateRequest({ query: searchPropertiesSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = req.query as unknown as z.infer<typeof searchPropertiesSchema>;
      const cacheKey = `ts:search:${JSON.stringify(q)}:${q.mine ? req.user?.id : 'pub'}`;
      if (!q.mine && isRedisAvailable()) {
        const cached = await getRedisClient().get(cacheKey).catch(() => null);
        if (cached) {
          const parsed = JSON.parse(cached);
          res.setHeader('X-Cache', 'HIT');
          sendSuccess(res, parsed.items, 200, parsed.meta);
          return;
        }
      }

      const where: Record<string, unknown> = {};
      if (q.mine && req.user) {
        if (!req.user.roles.includes(RoleCode.PLATFORM_ADMIN)) {
          where.staff = { some: { userId: req.user.id } };
        }
      } else {
        where.status = PropertyStatus.ACTIVE;
      }

      if (q.destination) {
        where.destination = {
          OR: [
            { slug: { equals: q.destination, mode: 'insensitive' } },
            { name: { contains: q.destination, mode: 'insensitive' } },
            { country: { contains: q.destination, mode: 'insensitive' } },
          ],
        };
      }
      if (q.q) {
        where.OR = [
          { name: { contains: q.q, mode: 'insensitive' } },
          { shortSummary: { contains: q.q, mode: 'insensitive' } },
          { destination: { name: { contains: q.q, mode: 'insensitive' } } },
        ];
      }
      if (q.propertyType) where.propertyType = q.propertyType;
      if (q.starRating) where.starRating = { gte: q.starRating };
      if (q.minRating) where.guestRating = { gte: q.minRating };
      if (q.amenity) {
        where.amenities = { some: { amenity: { code: q.amenity } } };
      }

      const allMatching = await prisma.property.findMany({
        where: where as never,
        include: {
          destination: true,
          address: true,
          images: { orderBy: { sortOrder: 'asc' } },
          amenities: { include: { amenity: true } },
          roomTypes: {
            where: { isActive: true, ...(q.guests ? { maxGuests: { gte: q.guests } } : {}) },
            orderBy: { basePrice: 'asc' },
          },
        },
      });

      const filtered = allMatching
        .map((prop) => {
          const minRoomPrice = prop.roomTypes[0] ? Number(prop.roomTypes[0].basePrice) : null;
          return { ...prop, startingPrice: minRoomPrice };
        })
        .filter((prop) => {
          if (q.guests && prop.roomTypes.length === 0) return false;
          if (q.minPrice !== undefined && (prop.startingPrice === null || prop.startingPrice < q.minPrice)) {
            return false;
          }
          if (q.maxPrice !== undefined && (prop.startingPrice === null || prop.startingPrice > q.maxPrice)) {
            return false;
          }
          return true;
        });

      // Ranking via Python FastAPI when sortBy === 'recommended'
      if (q.sortBy === 'recommended' && filtered.length > 1) {
        const rankResult = await pythonServiceClient.rankProperties({
          query: q.q ?? q.destination ?? '',
          properties: filtered.map((p) => ({
            propertyId: p.id,
            guestRating: Number(p.guestRating),
            reviewCount: p.reviewCount,
            starRating: p.starRating,
            startingPrice: p.startingPrice ?? 300,
            amenityCount: p.amenities.length,
          })),
        });
        if (rankResult?.rankings) {
          const scoreMap = new Map(rankResult.rankings.map((r) => [r.propertyId, r.score]));
          filtered.sort((a, b) => (scoreMap.get(b.id) ?? 0) - (scoreMap.get(a.id) ?? 0));
        }
      } else if (q.sortBy === 'price_asc') {
        filtered.sort((a, b) => (a.startingPrice ?? 99999) - (b.startingPrice ?? 99999));
      } else if (q.sortBy === 'price_desc') {
        filtered.sort((a, b) => (b.startingPrice ?? 0) - (a.startingPrice ?? 0));
      } else if (q.sortBy === 'rating') {
        filtered.sort((a, b) => Number(b.guestRating) - Number(a.guestRating));
      }

      const total = filtered.length;
      const start = (q.page - 1) * q.limit;
      const paged = filtered.slice(start, start + q.limit);
      const meta = { pagination: buildPagination(q.page, q.limit, total) };

      if (!q.mine && isRedisAvailable()) {
        await getRedisClient()
          .set(cacheKey, JSON.stringify({ items: paged, meta }), 'EX', 60)
          .catch(() => {});
      }

      sendSuccess(res, paged, 200, meta);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idOrSlug = String(req.params.id);
    const isUuid = /^[0-9a-f-]{36}$/i.test(idOrSlug);
    const property = await prisma.property.findFirst({
      where: isUuid ? { id: idOrSlug } : { slug: idOrSlug },
      include: {
        destination: true,
        address: true,
        images: { orderBy: { sortOrder: 'asc' } },
        amenities: { include: { amenity: true } },
        cancellationPolicies: true,
        roomTypes: {
          where: { isActive: true },
          include: {
            images: { orderBy: { sortOrder: 'asc' } },
            amenities: { include: { amenity: true } },
            ratePlans: {
              where: { isActive: true },
              include: { cancellationPolicy: true, seasonalRates: { where: { isActive: true } } },
            },
          },
          orderBy: { basePrice: 'asc' },
        },
      },
    });
    if (!property) throw new NotFoundError('Property not found');
    sendSuccess(res, property);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  validateRequest({ body: createPropertySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof createPropertySchema>;
      const slug =
        body.slug ??
        `${body.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')}-${Date.now().toString().slice(-4)}`;

      const geocoded = await mapsAdapter.geocode(`${body.address.line1}, ${body.address.city}, ${body.address.country}`);

      const created = await prisma.$transaction(async (tx) => {
        const address = await tx.address.create({
          data: {
            ...body.address,
            latitude: geocoded.latitude,
            longitude: geocoded.longitude,
          },
        });

        const property = await tx.property.create({
          data: {
            destinationId: body.destinationId,
            addressId: address.id,
            slug,
            name: body.name,
            propertyType: body.propertyType,
            starRating: body.starRating,
            description: body.description,
            shortSummary: body.shortSummary,
            timezone: body.timezone || geocoded.timezone,
            currency: body.currency,
            taxRatePercent: body.taxRatePercent,
            serviceFeePercent: body.serviceFeePercent,
            status: PropertyStatus.ACTIVE,
          },
        });

        await tx.propertyStaff.create({
          data: {
            propertyId: property.id,
            userId: req.user!.id,
            staffRole: 'OWNER_MANAGER',
            isPrimary: true,
          },
        });

        await tx.cancellationPolicy.create({
          data: {
            propertyId: property.id,
            name: 'Standard Flexible 48h',
            policyType: 'FLEXIBLE',
            freeCancelHours: 48,
            penaltyPercent: 25,
            description: 'Free cancellation up to 48 hours before check-in.',
            isDefault: true,
          },
        });

        if (body.imageUrls.length > 0) {
          await tx.propertyImage.createMany({
            data: body.imageUrls.map((url, idx) => ({
              propertyId: property.id,
              url,
              isPrimary: idx === 0,
              sortOrder: idx,
            })),
          });
        }

        if (body.amenityCodes.length > 0) {
          const amenities = await tx.amenity.findMany({ where: { code: { in: body.amenityCodes } } });
          if (amenities.length > 0) {
            await tx.propertyAmenity.createMany({
              data: amenities.map((a) => ({ propertyId: property.id, amenityId: a.id })),
            });
          }
        }

        return property;
      });

      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.roles[0],
        action: 'PROPERTY_CREATED',
        resourceType: 'property',
        resourceId: created.id,
        requestId: res.locals.requestId,
        ipAddress: req.ip,
      });

      await invalidateSearchCache();
      sendCreated(res, created);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  validateRequest({ body: updatePropertySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const propertyId = String(req.params.id);
      await assertPropertyAccess(req.user!, propertyId);
      const updated = await prisma.property.update({
        where: { id: propertyId },
        data: req.body,
      });
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.roles[0],
        action: 'PROPERTY_UPDATED',
        resourceType: 'property',
        resourceId: updated.id,
        requestId: res.locals.requestId,
        changes: req.body,
      });
      await invalidateSearchCache();
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/:id',
  authenticate,
  requireRoles(RoleCode.PROPERTY_MANAGER, RoleCode.PLATFORM_ADMIN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const propertyId = String(req.params.id);
      await assertPropertyAccess(req.user!, propertyId);
      const archived = await prisma.property.update({
        where: { id: propertyId },
        data: { status: PropertyStatus.INACTIVE },
      });
      await recordAuditLog({
        actorId: req.user!.id,
        actorRole: req.user!.roles[0],
        action: 'PROPERTY_DEACTIVATED',
        resourceType: 'property',
        resourceId: archived.id,
        requestId: res.locals.requestId,
      });
      sendSuccess(res, archived);
    } catch (err) {
      next(err);
    }
  }
);

export const propertiesRoutes = router;
