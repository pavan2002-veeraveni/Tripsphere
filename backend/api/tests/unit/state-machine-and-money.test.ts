import { describe, it, expect } from 'vitest';
import { ReservationStatus } from '@prisma/client';
import {
  assertValidReservationTransition,
  canTransitionReservationStatus,
} from '../../src/common/state-machine';
import { toCents, fromCents, percentOfCents } from '../../src/utils/money';
import { enumerateStayNights, parseCalendarDate } from '../../src/utils/dates';
import { paymentAdapter } from '../../src/integrations/payment.adapter';
import { hmacSha256 } from '../../src/utils/crypto';
import { env } from '../../src/config/env';

describe('Reservation State Machine & Core Utilities', () => {
  it('allows valid lifecycle transitions and rejects invalid jumps', () => {
    expect(
      canTransitionReservationStatus(
        ReservationStatus.PENDING_HOLD,
        ReservationStatus.PAYMENT_PENDING
      )
    ).toBe(true);
    expect(
      canTransitionReservationStatus(
        ReservationStatus.PAYMENT_PENDING,
        ReservationStatus.CONFIRMED
      )
    ).toBe(true);
    expect(
      canTransitionReservationStatus(
        ReservationStatus.CONFIRMED,
        ReservationStatus.CANCELLED
      )
    ).toBe(true);

    expect(() =>
      assertValidReservationTransition(
        ReservationStatus.HOLD_EXPIRED,
        ReservationStatus.CONFIRMED
      )
    ).toThrow(/Invalid reservation status transition/);

    expect(() =>
      assertValidReservationTransition(
        ReservationStatus.REFUNDED,
        ReservationStatus.CONFIRMED
      )
    ).toThrow(/Invalid reservation status transition/);
  });

  it('performs exact integer-cents money calculations without float drift', () => {
    const subtotal = toCents('299.99') * 3;
    expect(fromCents(subtotal)).toBe('899.97');
    const tax = percentOfCents(subtotal, '14.75');
    expect(fromCents(tax)).toBe('132.75');
  });

  it('enumerates stay nights deterministically and rejects inverted dates', () => {
    const nights = enumerateStayNights('2026-12-30', '2027-01-02');
    expect(nights).toHaveLength(3);
    expect(nights[0].toISOString().slice(0, 10)).toBe('2026-12-30');
    expect(nights[2].toISOString().slice(0, 10)).toBe('2027-01-01');
    expect(() => enumerateStayNights('2026-12-10', '2026-12-10')).toThrow();
    expect(() => parseCalendarDate('2026-02-30')).toThrow();
  });

  it('verifies sandbox HMAC webhook signatures safely', () => {
    const body = JSON.stringify({ eventId: 'evt_1', eventType: 'payment.succeeded' });
    const sig = hmacSha256(body, env.PAYMENT_WEBHOOK_SECRET);
    expect(paymentAdapter.verifyWebhookSignature(body, `sha256=${sig}`)).toBe(true);
    expect(paymentAdapter.verifyWebhookSignature(body, 'sha256=tampered')).toBe(false);
  });
});
