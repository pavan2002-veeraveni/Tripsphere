import { ReservationStatus } from '@prisma/client';
import { ConflictError } from './errors';

const ALLOWED_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  PENDING_HOLD: [
    ReservationStatus.PAYMENT_PENDING,
    ReservationStatus.CONFIRMED,
    ReservationStatus.HOLD_EXPIRED,
    ReservationStatus.CANCELLED,
  ],
  PAYMENT_PENDING: [
    ReservationStatus.CONFIRMED,
    ReservationStatus.PAYMENT_FAILED,
    ReservationStatus.HOLD_EXPIRED,
    ReservationStatus.CANCELLED,
  ],
  CONFIRMED: [
    ReservationStatus.COMPLETED,
    ReservationStatus.CANCELLATION_REQUESTED,
    ReservationStatus.CANCELLED,
  ],
  COMPLETED: [],
  HOLD_EXPIRED: [],
  PAYMENT_FAILED: [
    ReservationStatus.PAYMENT_PENDING,
    ReservationStatus.CANCELLED,
  ],
  CANCELLATION_REQUESTED: [
    ReservationStatus.CANCELLED,
    ReservationStatus.CONFIRMED,
  ],
  CANCELLED: [
    ReservationStatus.REFUND_PENDING,
    ReservationStatus.PARTIALLY_REFUNDED,
    ReservationStatus.REFUNDED,
  ],
  REFUND_PENDING: [
    ReservationStatus.PARTIALLY_REFUNDED,
    ReservationStatus.REFUNDED,
  ],
  PARTIALLY_REFUNDED: [ReservationStatus.REFUNDED],
  REFUNDED: [],
};

export function canTransitionReservationStatus(
  from: ReservationStatus,
  to: ReservationStatus
): boolean {
  if (from === to) return false;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidReservationTransition(
  from: ReservationStatus,
  to: ReservationStatus
): void {
  if (!canTransitionReservationStatus(from, to)) {
    throw new ConflictError(
      `Invalid reservation status transition from ${from} to ${to}`,
      { fromStatus: from, toStatus: to },
      'INVALID_STATE_TRANSITION'
    );
  }
}

export function getAllowedTransitions(from: ReservationStatus): ReservationStatus[] {
  return ALLOWED_TRANSITIONS[from] ?? [];
}
