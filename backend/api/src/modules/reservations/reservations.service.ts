import { HoldStatus, PaymentStatus, Prisma, ReservationStatus, RoleCode } from '@prisma/client';
import { prisma } from '../../config/database';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../common/errors';
import { assertValidReservationTransition } from '../../common/state-machine';
import { enumerateStayNights, formatCalendarDate } from '../../utils/dates';
import { generateBookingReference } from '../../utils/crypto';
import { recordAuditLog } from '../audit-logs/audit.service';
import { dispatchNotification } from '../notifications/notifications.service';
import { hotelInventoryAdapter } from '../../integrations/inventory-sync.adapter';

export interface CreateReservationInput {
  userId: string;
  holdId: string;
  itineraryId?: string;
  specialRequests?: string;
  primaryGuest: {
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
    nationality?: string;
  };
}

export async function createReservationFromHold(
  input: CreateReservationInput,
  meta: { requestId?: string; ipAddress?: string }
) {
  const reservation = await prisma.$transaction(async (tx) => {
    const lockedHolds = await tx.$queryRaw<
      {
        id: string;
        user_id: string;
        property_id: string;
        room_type_id: string;
        rate_plan_id: string;
        check_in_date: Date;
        check_out_date: Date;
        rooms_count: number;
        guests_count: number;
        quoted_subtotal: Prisma.Decimal;
        quoted_taxes: Prisma.Decimal;
        quoted_fees: Prisma.Decimal;
        quoted_total: Prisma.Decimal;
        currency: string;
        status: HoldStatus;
        expires_at: Date;
      }[]
    >`
      SELECT * FROM inventory_holds WHERE id = ${input.holdId}::uuid FOR UPDATE
    `;

    const hold = lockedHolds[0];
    if (!hold) throw new NotFoundError('Inventory hold not found');
    if (hold.user_id !== input.userId) {
      throw new ForbiddenError('Hold belongs to a different user');
    }
    if (hold.status !== HoldStatus.ACTIVE) {
      throw new ConflictError(`Cannot book hold in status ${hold.status}`, undefined, 'HOLD_NOT_ACTIVE');
    }
    if (new Date(hold.expires_at) <= new Date()) {
      throw new ConflictError('Inventory hold has expired; please create a new hold', undefined, 'HOLD_EXPIRED');
    }

    const existingForHold = await tx.reservation.findUnique({ where: { holdId: hold.id } });
    if (existingForHold) {
      return existingForHold;
    }

    const nights = enumerateStayNights(
      formatCalendarDate(new Date(hold.check_in_date)),
      formatCalendarDate(new Date(hold.check_out_date))
    );

    const guest = await tx.guest.create({
      data: {
        firstName: input.primaryGuest.firstName,
        lastName: input.primaryGuest.lastName,
        email: input.primaryGuest.email,
        phone: input.primaryGuest.phone ?? null,
        nationality: input.primaryGuest.nationality ?? null,
      },
    });

    const bookingReference = generateBookingReference();

    const created = await tx.reservation.create({
      data: {
        bookingReference,
        userId: input.userId,
        propertyId: hold.property_id,
        holdId: hold.id,
        itineraryId: input.itineraryId ?? null,
        checkInDate: hold.check_in_date,
        checkOutDate: hold.check_out_date,
        nightsCount: nights.length,
        guestsCount: hold.guests_count,
        status: ReservationStatus.PENDING_HOLD,
        subtotalAmount: hold.quoted_subtotal,
        discountAmount: 0,
        taxAmount: hold.quoted_taxes,
        serviceFeeAmount: hold.quoted_fees,
        totalAmount: hold.quoted_total,
        currency: hold.currency,
        specialRequests: input.specialRequests ?? null,
        rooms: {
          create: {
            roomTypeId: hold.room_type_id,
            ratePlanId: hold.rate_plan_id,
            roomsCount: hold.rooms_count,
            nightlySnapshot: nights.map((d) => ({ date: formatCalendarDate(d) })),
            subtotalAmount: hold.quoted_subtotal,
          },
        },
        guests: {
          create: {
            guestId: guest.id,
            isPrimary: true,
          },
        },
        statusHistory: {
          create: {
            fromStatus: null,
            toStatus: ReservationStatus.PENDING_HOLD,
            actorId: input.userId,
            reason: 'Reservation created from active inventory hold',
          },
        },
      },
      include: {
        property: { select: { id: true, name: true, slug: true, timezone: true } },
        rooms: { include: { roomType: true, ratePlan: true } },
        guests: { include: { guest: true } },
        statusHistory: true,
      },
    });

    return created;
  });

  await recordAuditLog({
    actorId: input.userId,
    actorRole: RoleCode.TRAVELER,
    action: 'RESERVATION_CREATED',
    resourceType: 'reservation',
    resourceId: reservation.id,
    requestId: meta.requestId,
    ipAddress: meta.ipAddress,
    changes: { bookingReference: reservation.bookingReference, holdId: input.holdId },
  });

  return reservation;
}

/**
 * Authoritatively confirms a reservation inside a transaction ONLY when a SUCCEEDED
 * Payment record exists. Converts held_units -> reserved_units atomically.
 */
export async function confirmReservationWithVerifiedPayment(
  reservationId: string,
  actorId?: string,
  reason = 'Payment verified server-side'
) {
  const confirmed = await prisma.$transaction(async (tx) => {
    const lockedRes = await tx.$queryRaw<{ id: string; status: ReservationStatus; hold_id: string | null; user_id: string; property_id: string; booking_reference: string }[]>`
      SELECT id, status, hold_id, user_id, property_id, booking_reference
      FROM reservations
      WHERE id = ${reservationId}::uuid
      FOR UPDATE
    `;
    const resRow = lockedRes[0];
    if (!resRow) throw new NotFoundError('Reservation not found');

    if (resRow.status === ReservationStatus.CONFIRMED) {
      return tx.reservation.findUnique({
        where: { id: reservationId },
        include: {
          property: true,
          user: { select: { id: true, email: true, firstName: true } },
          rooms: { include: { roomType: true, ratePlan: true } },
          payments: true,
          statusHistory: true,
        },
      });
    }

    assertValidReservationTransition(resRow.status, ReservationStatus.CONFIRMED);

    const succeededPayment = await tx.payment.findFirst({
      where: { reservationId, status: PaymentStatus.SUCCEEDED },
    });
    if (!succeededPayment) {
      throw new ConflictError(
        'Reservation cannot be confirmed without a verified SUCCEEDED payment',
        undefined,
        'PAYMENT_NOT_VERIFIED'
      );
    }

    if (resRow.hold_id) {
      const lockedHolds = await tx.$queryRaw<{ id: string; status: HoldStatus; expires_at: Date; room_type_id: string; check_in_date: Date; check_out_date: Date; rooms_count: number }[]>`
        SELECT id, status, expires_at, room_type_id, check_in_date, check_out_date, rooms_count
        FROM inventory_holds
        WHERE id = ${resRow.hold_id}::uuid
        FOR UPDATE
      `;
      const hold = lockedHolds[0];
      if (!hold || hold.status !== HoldStatus.ACTIVE || new Date(hold.expires_at) <= new Date()) {
        throw new ConflictError('Linked inventory hold is no longer active', undefined, 'HOLD_UNAVAILABLE');
      }

      const nights = enumerateStayNights(
        formatCalendarDate(new Date(hold.check_in_date)),
        formatCalendarDate(new Date(hold.check_out_date))
      );

      for (const dt of nights) {
        const updatedCount = await tx.$executeRaw`
          UPDATE room_inventory
          SET
            held_units = GREATEST(0, held_units - ${hold.rooms_count}),
            reserved_units = reserved_units + ${hold.rooms_count},
            updated_at = NOW()
          WHERE room_type_id = ${hold.room_type_id}::uuid
            AND date = ${dt}::date
            AND held_units >= ${hold.rooms_count}
            AND (total_units - reserved_units - (held_units - ${hold.rooms_count}) - blocked_units) >= ${hold.rooms_count}
        `;
        if (updatedCount !== 1) {
          throw new ConflictError(
            `Inventory conversion failed on ${formatCalendarDate(dt)}`,
            undefined,
            'INVENTORY_CONVERSION_FAILED'
          );
        }
      }

      await tx.inventoryHold.update({
        where: { id: hold.id },
        data: { status: HoldStatus.CONVERTED },
      });
    }

    const updated = await tx.reservation.update({
      where: { id: reservationId },
      data: {
        status: ReservationStatus.CONFIRMED,
        confirmedAt: new Date(),
      },
      include: {
        property: true,
        user: { select: { id: true, email: true, firstName: true } },
        rooms: { include: { roomType: true, ratePlan: true } },
        payments: true,
        statusHistory: true,
      },
    });

    await tx.reservationStatusHistory.create({
      data: {
        reservationId,
        fromStatus: resRow.status,
        toStatus: ReservationStatus.CONFIRMED,
        actorId: actorId ?? resRow.user_id,
        reason,
      },
    });

    return updated;
  });

  if (confirmed && 'user' in confirmed && confirmed.user) {
    await dispatchNotification({
      userId: confirmed.userId,
      userEmail: confirmed.user.email,
      type: 'RESERVATION_CONFIRMED',
      title: `Booking Confirmed: ${confirmed.bookingReference}`,
      message: `Your reservation at ${confirmed.property.name} is confirmed for ${formatCalendarDate(confirmed.checkInDate)} to ${formatCalendarDate(confirmed.checkOutDate)}.`,
      metadata: { reservationId: confirmed.id, bookingReference: confirmed.bookingReference },
      sendEmail: true,
    });
    await hotelInventoryAdapter.pushReservationSync(confirmed.propertyId, confirmed.bookingReference);
  }

  return confirmed;
}

export async function getAuthorizedReservation(
  reservationIdOrRef: string,
  requester: { id: string; roles: RoleCode[] }
) {
  const isUuid = /^[0-9a-f-]{36}$/i.test(reservationIdOrRef);
  const reservation = await prisma.reservation.findFirst({
    where: isUuid ? { id: reservationIdOrRef } : { bookingReference: reservationIdOrRef },
    include: {
      property: { include: { address: true, images: { take: 1 } } },
      rooms: { include: { roomType: true, ratePlan: { include: { cancellationPolicy: true } } } },
      guests: { include: { guest: true } },
      payments: { include: { transactions: true } },
      refunds: true,
      statusHistory: { orderBy: { createdAt: 'asc' } },
      hold: true,
    },
  });

  if (!reservation) throw new NotFoundError('Reservation not found');

  const isSupportOrAdmin = requester.roles.some(
    (r) => r === RoleCode.BOOKING_SUPPORT || r === RoleCode.PLATFORM_ADMIN
  );
  if (isSupportOrAdmin) return reservation;

  if (reservation.userId === requester.id) return reservation;

  if (requester.roles.includes(RoleCode.PROPERTY_MANAGER)) {
    const staff = await prisma.propertyStaff.findUnique({
      where: { propertyId_userId: { propertyId: reservation.propertyId, userId: requester.id } },
    });
    if (staff) return reservation;
  }

  throw new ForbiddenError('You do not have permission to view this reservation');
}
