import {
  HoldStatus,
  PaymentStatus,
  PaymentTransactionType,
  RefundStatus,
  ReservationStatus,
  RoleCode,
} from '@prisma/client';
import { prisma } from '../../config/database';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors';
import { assertValidReservationTransition } from '../../common/state-machine';
import { enumerateStayNights, formatCalendarDate, hoursUntilCheckIn } from '../../utils/dates';
import { pythonServiceClient } from '../../integrations/python.client';
import { paymentAdapter } from '../../integrations/payment.adapter';
import { releaseHold } from '../holds/holds.service';
import { recordAuditLog } from '../audit-logs/audit.service';
import { dispatchNotification } from '../notifications/notifications.service';
import { toCents } from '../../utils/money';

export async function cancelReservationAndProcessRefund(input: {
  reservationId: string;
  actor: { id: string; roles: RoleCode[] };
  reason: string;
  requestId?: string;
  ipAddress?: string;
}) {
  const reservation = await prisma.reservation.findUnique({
    where: { id: input.reservationId },
    include: {
      property: true,
      user: { select: { id: true, email: true } },
      rooms: { include: { ratePlan: { include: { cancellationPolicy: true } } } },
      payments: { where: { status: PaymentStatus.SUCCEEDED }, orderBy: { createdAt: 'desc' } },
    },
  });

  if (!reservation) throw new NotFoundError('Reservation not found');

  const isSupportOrAdmin = input.actor.roles.some(
    (r) => r === RoleCode.BOOKING_SUPPORT || r === RoleCode.PLATFORM_ADMIN
  );
  let isAssignedManager = false;
  if (input.actor.roles.includes(RoleCode.PROPERTY_MANAGER)) {
    const staff = await prisma.propertyStaff.findUnique({
      where: { propertyId_userId: { propertyId: reservation.propertyId, userId: input.actor.id } },
    });
    isAssignedManager = Boolean(staff);
  }

  if (reservation.userId !== input.actor.id && !isSupportOrAdmin && !isAssignedManager) {
    throw new ForbiddenError('Not authorized to cancel this reservation');
  }

  if (
    reservation.status === ReservationStatus.CANCELLED ||
    reservation.status === ReservationStatus.REFUNDED ||
    reservation.status === ReservationStatus.PARTIALLY_REFUNDED
  ) {
    throw new ConflictError(`Reservation is already in terminal state ${reservation.status}`);
  }

  assertValidReservationTransition(reservation.status, ReservationStatus.CANCELLED);

  const primaryRoom = reservation.rooms[0];
  const policy = primaryRoom?.ratePlan.cancellationPolicy;
  const hrsRemaining = hoursUntilCheckIn(
    reservation.checkInDate,
    reservation.property.checkInTime,
    reservation.property.timezone
  );

  const feeCalc = await pythonServiceClient.calculateCancellationFee({
    totalAmount: reservation.totalAmount.toString(),
    hoursUntilCheckIn: hrsRemaining,
    freeCancelHours: policy?.freeCancelHours ?? 48,
    penaltyPercent: policy?.penaltyPercent.toString() ?? '100.00',
    fixedPenaltyAmount: policy?.fixedPenaltyAmount.toString() ?? '0.00',
    isRefundable: primaryRoom?.ratePlan.isRefundable ?? true,
  });

  const capturedPayment = reservation.payments[0];
  const wasConfirmed = reservation.status === ReservationStatus.CONFIRMED;

  // Release hold if still unconfirmed
  if (!wasConfirmed && reservation.holdId) {
    await releaseHold(reservation.holdId, HoldStatus.RELEASED, undefined, true);
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const lockedRes = await tx.$queryRaw<{ status: ReservationStatus }[]>`
      SELECT status FROM reservations WHERE id = ${reservation.id}::uuid FOR UPDATE
    `;
    const currentStatus = lockedRes[0]?.status;
    if (!currentStatus) throw new NotFoundError('Reservation not found');
    assertValidReservationTransition(currentStatus, ReservationStatus.CANCELLED);

    if (wasConfirmed && primaryRoom) {
      const nights = enumerateStayNights(
        formatCalendarDate(reservation.checkInDate),
        formatCalendarDate(reservation.checkOutDate)
      );
      await tx.$executeRaw`
        UPDATE room_inventory
        SET reserved_units = GREATEST(0, reserved_units - ${primaryRoom.roomsCount}), updated_at = NOW()
        WHERE room_type_id = ${primaryRoom.roomTypeId}::uuid
          AND date = ANY(${nights}::date[])
      `;
    }

    await tx.reservation.update({
      where: { id: reservation.id },
      data: {
        status: ReservationStatus.CANCELLED,
        cancellationReason: input.reason,
        cancelledAt: new Date(),
      },
    });

    await tx.reservationStatusHistory.create({
      data: {
        reservationId: reservation.id,
        fromStatus: currentStatus,
        toStatus: ReservationStatus.CANCELLED,
        actorId: input.actor.id,
        reason: input.reason,
      },
    });

    let refundRecord = null;
    let finalStatus: ReservationStatus = ReservationStatus.CANCELLED;

    if (capturedPayment && toCents(feeCalc.refundableAmount) > 0) {
      const existingRefund = await tx.refund.findFirst({
        where: {
          paymentId: capturedPayment.id,
          status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSING, RefundStatus.SUCCEEDED] },
        },
      });

      if (existingRefund) {
        refundRecord = existingRefund;
      } else {
        const refundOutcome = await paymentAdapter.processRefund({
          providerReference: capturedPayment.providerReference ?? capturedPayment.providerIntentId ?? '',
          amount: feeCalc.refundableAmount,
          currency: reservation.currency,
          reason: input.reason,
        });

        const isPartial = toCents(feeCalc.cancellationFee) > 0;
        finalStatus =
          refundOutcome.status === 'SUCCEEDED'
            ? isPartial
              ? ReservationStatus.PARTIALLY_REFUNDED
              : ReservationStatus.REFUNDED
            : ReservationStatus.REFUND_PENDING;

        refundRecord = await tx.refund.create({
          data: {
            reservationId: reservation.id,
            paymentId: capturedPayment.id,
            requestedById: input.actor.id,
            providerRefundId: refundOutcome.providerRefundId,
            grossAmount: reservation.totalAmount,
            cancellationFee: feeCalc.cancellationFee,
            refundableAmount: feeCalc.refundableAmount,
            currency: reservation.currency,
            status: refundOutcome.status === 'SUCCEEDED' ? RefundStatus.SUCCEEDED : RefundStatus.FAILED,
            reason: input.reason,
            processedAt: refundOutcome.processedAt,
          },
        });

        await tx.paymentTransaction.create({
          data: {
            paymentId: capturedPayment.id,
            transactionType: PaymentTransactionType.REFUND,
            amount: feeCalc.refundableAmount,
            currency: reservation.currency,
            providerEventId: refundOutcome.providerRefundId,
            status: refundOutcome.status,
          },
        });

        await tx.reservation.update({
          where: { id: reservation.id },
          data: { status: finalStatus },
        });

        await tx.reservationStatusHistory.create({
          data: {
            reservationId: reservation.id,
            fromStatus: ReservationStatus.CANCELLED,
            toStatus: finalStatus,
            actorId: input.actor.id,
            reason: `Refund ${refundOutcome.status}: ${feeCalc.refundableAmount} ${reservation.currency}`,
          },
        });
      }
    }

    const updatedReservation = await tx.reservation.findUnique({
      where: { id: reservation.id },
      include: { statusHistory: { orderBy: { createdAt: 'asc' } }, refunds: true },
    });

    return { reservation: updatedReservation, refund: refundRecord, feeCalculation: feeCalc };
  });

  await recordAuditLog({
    actorId: input.actor.id,
    actorRole: input.actor.roles[0],
    action: 'RESERVATION_CANCELLED',
    resourceType: 'reservation',
    resourceId: reservation.id,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
    changes: {
      reason: input.reason,
      cancellationFee: feeCalc.cancellationFee,
      refundableAmount: feeCalc.refundableAmount,
    },
  });

  await dispatchNotification({
    userId: reservation.userId,
    userEmail: reservation.user.email,
    type: 'RESERVATION_CANCELLED',
    title: `Reservation Cancelled: ${reservation.bookingReference}`,
    message: `Your reservation at ${reservation.property.name} has been cancelled. Refundable amount: ${feeCalc.refundableAmount} ${reservation.currency}.`,
    metadata: { reservationId: reservation.id, refundId: txResult.refund?.id },
    sendEmail: true,
  });

  return txResult;
}
