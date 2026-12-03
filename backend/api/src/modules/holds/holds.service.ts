import { HoldStatus, Prisma, ReservationStatus } from '@prisma/client';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../common/errors';
import { enumerateStayNights, formatCalendarDate, todayInTimezone } from '../../utils/dates';
import { pythonServiceClient } from '../../integrations/python.client';
import { logger } from '../../config/logger';

interface LockedInventoryRow {
  id: string;
  date: Date;
  total_units: number;
  reserved_units: number;
  held_units: number;
  blocked_units: number;
  override_price: Prisma.Decimal | null;
  is_closed: boolean;
}

export async function createInventoryHold(input: {
  userId: string;
  propertyId: string;
  roomTypeId: string;
  ratePlanId: string;
  checkInDate: string;
  checkOutDate: string;
  roomsCount: number;
  guestsCount: number;
  idempotencyKey?: string;
}) {
  const nights = enumerateStayNights(input.checkInDate, input.checkOutDate);

  const property = await prisma.property.findUnique({ where: { id: input.propertyId } });
  if (!property || property.status !== 'ACTIVE') {
    throw new NotFoundError('Active property not found');
  }

  const todayLocal = todayInTimezone(property.timezone);
  if (input.checkInDate < todayLocal) {
    throw new BadRequestError(`Check-in date cannot be in the past for property timezone (${property.timezone})`);
  }

  const roomType = await prisma.roomType.findUnique({ where: { id: input.roomTypeId } });
  if (!roomType || roomType.propertyId !== property.id || !roomType.isActive) {
    throw new NotFoundError('Active room type not found for this property');
  }

  if (roomType.maxGuests * input.roomsCount < input.guestsCount) {
    throw new BadRequestError(
      `Selected ${input.roomsCount} room(s) accommodate up to ${roomType.maxGuests * input.roomsCount} guests`
    );
  }

  const ratePlan = await prisma.ratePlan.findUnique({
    where: { id: input.ratePlanId },
    include: { seasonalRates: { where: { isActive: true }, orderBy: { priority: 'desc' } } },
  });
  if (!ratePlan || ratePlan.roomTypeId !== roomType.id || !ratePlan.isActive) {
    throw new NotFoundError('Active rate plan not found for this room type');
  }

  if (nights.length < ratePlan.minNights || nights.length > ratePlan.maxNights) {
    throw new BadRequestError(
      `Rate plan requires stay between ${ratePlan.minNights} and ${ratePlan.maxNights} nights`
    );
  }

  // First execute transactional SELECT FOR UPDATE in deterministic date order to prevent overbooking & deadlocks
  const expiresAt = new Date(Date.now() + env.HOLD_TTL_MINUTES * 60 * 1000);

  const txResult = await prisma.$transaction(
    async (tx) => {
      const lockedRows = await tx.$queryRaw<LockedInventoryRow[]>`
        SELECT id, date, total_units, reserved_units, held_units, blocked_units, override_price, is_closed
        FROM room_inventory
        WHERE room_type_id = ${roomType.id}::uuid
          AND date = ANY(${nights}::date[])
        ORDER BY date ASC
        FOR UPDATE
      `;

      const rowByDate = new Map(lockedRows.map((r) => [formatCalendarDate(new Date(r.date)), r]));
      const quoteNights = [];

      for (const dt of nights) {
        const key = formatCalendarDate(dt);
        const row = rowByDate.get(key);
        if (!row) {
          throw new ConflictError(
            `No inventory configured for ${key}`,
            { date: key },
            'INVENTORY_NOT_CONFIGURED'
          );
        }
        if (row.is_closed) {
          throw new ConflictError(
            `Room is closed for check-in/stay on ${key}`,
            { date: key },
            'INVENTORY_CLOSED'
          );
        }
        const available = row.total_units - row.reserved_units - row.held_units - row.blocked_units;
        if (available < input.roomsCount) {
          throw new ConflictError(
            `Insufficient inventory on ${key}: requested ${input.roomsCount}, available ${Math.max(0, available)}`,
            { date: key, available: Math.max(0, available), requested: input.roomsCount },
            'INSUFFICIENT_INVENTORY'
          );
        }

        const matchingSeason = ratePlan.seasonalRates.find(
          (sr) => sr.startDate <= dt && sr.endDate >= dt
        );

        quoteNights.push({
          date: key,
          overridePrice: row.override_price ? row.override_price.toString() : null,
          seasonalMultiplier: matchingSeason ? matchingSeason.multiplier.toString() : null,
          seasonalFlatAdjustment: matchingSeason ? matchingSeason.flatAdjustment.toString() : null,
          availableUnits: available,
          totalUnits: row.total_units,
        });
      }

      const quote = await pythonServiceClient.calculatePricingQuote({
        basePrice: roomType.basePrice.toString(),
        rateModifier: ratePlan.baseRateModifier.toString(),
        discountPercent: ratePlan.discountPercent.toString(),
        taxRatePercent: property.taxRatePercent.toString(),
        serviceFeePercent: property.serviceFeePercent.toString(),
        roomsCount: input.roomsCount,
        nights: quoteNights,
      });

      // Atomically increment held_units on every night row
      for (const dt of nights) {
        const key = formatCalendarDate(dt);
        const row = rowByDate.get(key)!;
        const updatedCount = await tx.$executeRaw`
          UPDATE room_inventory
          SET held_units = held_units + ${input.roomsCount}, updated_at = NOW()
          WHERE id = ${row.id}::uuid
            AND (total_units - reserved_units - held_units - blocked_units) >= ${input.roomsCount}
            AND is_closed = false
        `;
        if (updatedCount !== 1) {
          throw new ConflictError(
            `Concurrent inventory exhaustion on ${key}`,
            { date: key },
            'CONCURRENT_INVENTORY_EXHAUSTED'
          );
        }
      }

      const hold = await tx.inventoryHold.create({
        data: {
          userId: input.userId,
          propertyId: property.id,
          roomTypeId: roomType.id,
          ratePlanId: ratePlan.id,
          checkInDate: nights[0],
          checkOutDate: new Date(nights[nights.length - 1].getTime() + 86400000),
          roomsCount: input.roomsCount,
          guestsCount: input.guestsCount,
          quotedSubtotal: quote.subtotalAmount,
          quotedTaxes: quote.taxAmount,
          quotedFees: quote.serviceFeeAmount,
          quotedTotal: quote.totalAmount,
          currency: property.currency,
          status: HoldStatus.ACTIVE,
          expiresAt,
          idempotencyKey: input.idempotencyKey ?? null,
        },
        include: {
          property: { select: { id: true, name: true, slug: true, timezone: true } },
          roomType: { select: { id: true, name: true, code: true } },
          ratePlan: { select: { id: true, name: true, code: true, isRefundable: true } },
        },
      });

      return { hold, quote };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10000 }
  );

  return txResult;
}

export async function getHoldById(holdId: string, userId: string, isPrivileged: boolean) {
  const hold = await prisma.inventoryHold.findUnique({
    where: { id: holdId },
    include: {
      property: { select: { id: true, name: true, slug: true, timezone: true, currency: true } },
      roomType: { select: { id: true, name: true, code: true } },
      ratePlan: { include: { cancellationPolicy: true } },
      reservation: { select: { id: true, bookingReference: true, status: true } },
    },
  });
  if (!hold) throw new NotFoundError('Inventory hold not found');
  if (hold.userId !== userId && !isPrivileged) {
    throw new ForbiddenError('Cannot access another user hold');
  }
  return hold;
}

export async function releaseHold(
  holdId: string,
  targetStatus: 'RELEASED' | 'EXPIRED',
  actorUserId?: string,
  isPrivileged = false
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string; user_id: string; status: string; room_type_id: string; check_in_date: Date; check_out_date: Date; rooms_count: number }[]>`
      SELECT id, user_id, status, room_type_id, check_in_date, check_out_date, rooms_count
      FROM inventory_holds
      WHERE id = ${holdId}::uuid
      FOR UPDATE
    `;
    const hold = locked[0];
    if (!hold) throw new NotFoundError('Inventory hold not found');
    if (actorUserId && hold.user_id !== actorUserId && !isPrivileged) {
      throw new ForbiddenError('Cannot release another user hold');
    }

    if (hold.status !== HoldStatus.ACTIVE) {
      return tx.inventoryHold.findUnique({ where: { id: holdId } });
    }

    const nights = enumerateStayNights(
      formatCalendarDate(new Date(hold.check_in_date)),
      formatCalendarDate(new Date(hold.check_out_date))
    );

    await tx.$executeRaw`
      UPDATE room_inventory
      SET held_units = GREATEST(0, held_units - ${hold.rooms_count}), updated_at = NOW()
      WHERE room_type_id = ${hold.room_type_id}::uuid
        AND date = ANY(${nights}::date[])
    `;

    const updated = await tx.inventoryHold.update({
      where: { id: holdId },
      data: { status: targetStatus, releasedAt: new Date() },
    });

    if (targetStatus === HoldStatus.EXPIRED) {
      const linkedRes = await tx.reservation.findUnique({ where: { holdId } });
      if (
        linkedRes &&
        (linkedRes.status === ReservationStatus.PENDING_HOLD ||
          linkedRes.status === ReservationStatus.PAYMENT_PENDING)
      ) {
        await tx.reservation.update({
          where: { id: linkedRes.id },
          data: { status: ReservationStatus.HOLD_EXPIRED },
        });
        await tx.reservationStatusHistory.create({
          data: {
            reservationId: linkedRes.id,
            fromStatus: linkedRes.status,
            toStatus: ReservationStatus.HOLD_EXPIRED,
            reason: 'Inventory hold expired prior to payment confirmation',
          },
        });
      }
    }

    return updated;
  });
}

export async function expireOverdueHoldsBatch(): Promise<number> {
  const overdue = await prisma.inventoryHold.findMany({
    where: {
      status: HoldStatus.ACTIVE,
      expiresAt: { lte: new Date() },
    },
    select: { id: true },
    take: 100,
  });

  let expiredCount = 0;
  for (const h of overdue) {
    try {
      await releaseHold(h.id, HoldStatus.EXPIRED, undefined, true);
      expiredCount++;
    } catch (err) {
      logger.error({ err, holdId: h.id }, 'Failed to expire overdue hold');
    }
  }
  return expiredCount;
}
