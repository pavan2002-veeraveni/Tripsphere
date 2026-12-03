import { prisma } from '../../config/database';
import { NotFoundError, BadRequestError } from '../../common/errors';
import { enumerateStayNights, formatCalendarDate } from '../../utils/dates';
import { pythonServiceClient, PricingQuoteResponse } from '../../integrations/python.client';

export interface RoomAvailabilityResult {
  roomTypeId: string;
  code: string;
  name: string;
  description: string;
  maxGuests: number;
  maxAdults: number;
  maxChildren: number;
  bedConfiguration: string;
  sizeSqm: number;
  availableUnits: number;
  isAvailable: boolean;
  ratePlans: {
    ratePlanId: string;
    code: string;
    name: string;
    mealPlan: string;
    isRefundable: boolean;
    cancellationPolicy: {
      id: string;
      name: string;
      policyType: string;
      freeCancelHours: number;
      penaltyPercent: string;
      description: string;
    };
    quote: PricingQuoteResponse;
  }[];
}

export async function checkPropertyAvailability(input: {
  propertyId: string;
  checkInDate: string;
  checkOutDate: string;
  roomsCount: number;
  guestsCount: number;
}): Promise<{
  propertyId: string;
  propertyName: string;
  timezone: string;
  currency: string;
  checkInDate: string;
  checkOutDate: string;
  nightsCount: number;
  roomsCount: number;
  guestsCount: number;
  rooms: RoomAvailabilityResult[];
}> {
  const nights = enumerateStayNights(input.checkInDate, input.checkOutDate);

  const property = await prisma.property.findUnique({
    where: { id: input.propertyId },
    include: {
      roomTypes: {
        where: { isActive: true },
        include: {
          ratePlans: {
            where: { isActive: true },
            include: {
              cancellationPolicy: true,
              seasonalRates: { where: { isActive: true }, orderBy: { priority: 'desc' } },
            },
          },
          inventory: {
            where: {
              date: { in: nights },
            },
          },
        },
        orderBy: { basePrice: 'asc' },
      },
    },
  });

  if (!property) {
    throw new NotFoundError('Property not found');
  }

  const rooms: RoomAvailabilityResult[] = [];

  for (const room of property.roomTypes) {
    if (room.maxGuests * input.roomsCount < input.guestsCount) {
      continue;
    }

    const invByDate = new Map(
      room.inventory.map((inv) => [formatCalendarDate(inv.date), inv])
    );

    let minAvailable = Infinity;
    let anyClosed = false;

    const nightRows = nights.map((dt) => {
      const key = formatCalendarDate(dt);
      const row = invByDate.get(key);
      if (!row) {
        // If no explicit inventory row exists for that date, treat as 0 available unless seeded
        minAvailable = Math.min(minAvailable, 0);
        return { date: key, availableUnits: 0, totalUnits: room.totalRooms, overridePrice: null };
      }
      if (row.isClosed) anyClosed = true;
      const avail = Math.max(0, row.totalUnits - row.reservedUnits - row.heldUnits - row.blockedUnits);
      minAvailable = Math.min(minAvailable, avail);
      return {
        date: key,
        availableUnits: avail,
        totalUnits: row.totalUnits,
        overridePrice: row.overridePrice ? row.overridePrice.toString() : null,
      };
    });

    if (minAvailable === Infinity) minAvailable = 0;
    const isAvailable = !anyClosed && minAvailable >= input.roomsCount;

    const ratePlansResults = [];
    for (const rp of room.ratePlans) {
      if (nights.length < rp.minNights || nights.length > rp.maxNights) continue;

      const quoteNights = nightRows.map((nr) => {
        const dt = new Date(`${nr.date}T00:00:00Z`);
        const matchingSeason = rp.seasonalRates.find(
          (sr) => sr.startDate <= dt && sr.endDate >= dt
        );
        return {
          date: nr.date,
          overridePrice: nr.overridePrice,
          seasonalMultiplier: matchingSeason ? matchingSeason.multiplier.toString() : null,
          seasonalFlatAdjustment: matchingSeason ? matchingSeason.flatAdjustment.toString() : null,
          availableUnits: nr.availableUnits,
          totalUnits: nr.totalUnits,
        };
      });

      const quote = await pythonServiceClient.calculatePricingQuote({
        basePrice: room.basePrice.toString(),
        rateModifier: rp.baseRateModifier.toString(),
        discountPercent: rp.discountPercent.toString(),
        taxRatePercent: property.taxRatePercent.toString(),
        serviceFeePercent: property.serviceFeePercent.toString(),
        roomsCount: input.roomsCount,
        nights: quoteNights,
      });

      ratePlansResults.push({
        ratePlanId: rp.id,
        code: rp.code,
        name: rp.name,
        mealPlan: rp.mealPlan,
        isRefundable: rp.isRefundable,
        cancellationPolicy: {
          id: rp.cancellationPolicy.id,
          name: rp.cancellationPolicy.name,
          policyType: rp.cancellationPolicy.policyType,
          freeCancelHours: rp.cancellationPolicy.freeCancelHours,
          penaltyPercent: rp.cancellationPolicy.penaltyPercent.toString(),
          description: rp.cancellationPolicy.description,
        },
        quote,
      });
    }

    rooms.push({
      roomTypeId: room.id,
      code: room.code,
      name: room.name,
      description: room.description,
      maxGuests: room.maxGuests,
      maxAdults: room.maxAdults,
      maxChildren: room.maxChildren,
      bedConfiguration: room.bedConfiguration,
      sizeSqm: room.sizeSqm,
      availableUnits: anyClosed ? 0 : minAvailable,
      isAvailable,
      ratePlans: ratePlansResults,
    });
  }

  return {
    propertyId: property.id,
    propertyName: property.name,
    timezone: property.timezone,
    currency: property.currency,
    checkInDate: input.checkInDate,
    checkOutDate: input.checkOutDate,
    nightsCount: nights.length,
    roomsCount: input.roomsCount,
    guestsCount: input.guestsCount,
    rooms,
  };
}
