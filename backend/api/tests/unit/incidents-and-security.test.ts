import { describe, it, expect, vi, afterEach } from 'vitest';
import { pythonServiceClient } from '../../src/integrations/python.client';
import { ReservationStatus } from '@prisma/client';
import { assertValidReservationTransition } from '../../src/common/state-machine';
import { paymentAdapter } from '../../src/integrations/payment.adapter';

describe('Incident Simulation Regression Suite (Assessment 15)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Incident 05 (Provider Outage): falls back cleanly with identical Decimal cents pricing when FastAPI is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));

    const quote = await pythonServiceClient.calculatePricingQuote({
      basePrice: '200.00',
      rateModifier: '1.0000',
      discountPercent: '10.00',
      taxRatePercent: '12.00',
      serviceFeePercent: '5.00',
      roomsCount: 2,
      nights: [
        {
          date: '2026-12-10',
          seasonalMultiplier: '1.2000',
          availableUnits: 5,
          totalUnits: 10,
        },
      ],
    });

    expect(quote.source).toBe('express-fallback');
    // 200 * 1.2 = 240/room * 2 rooms = 480.00; -10% = 432.00; +12% tax (51.84) +5% fee (21.60) = 505.44
    expect(quote.subtotalAmount).toBe('480.00');
    expect(quote.discountAmount).toBe('48.00');
    expect(quote.taxAmount).toBe('51.84');
    expect(quote.serviceFeeAmount).toBe('21.60');
    expect(quote.totalAmount).toBe('505.44');
  });

  it('Incident 05 (Cancellation Fee Fallback): computes accurate refund when FastAPI times out', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('AbortError'));

    const fee = await pythonServiceClient.calculateCancellationFee({
      totalAmount: '500.00',
      hoursUntilCheckIn: 10,
      freeCancelHours: 48,
      penaltyPercent: '25.00',
      fixedPenaltyAmount: '25.00',
      isRefundable: true,
    });

    expect(fee.source).toBe('express-fallback');
    expect(fee.withinFreeWindow).toBe(false);
    expect(fee.cancellationFee).toBe('150.00');
    expect(fee.refundableAmount).toBe('350.00');
  });

  it('Incident 03 & 04: rejects invalid webhook signatures and blocks duplicate cancellation state transitions', () => {
    expect(paymentAdapter.verifyWebhookSignature('{"eventId":"e1"}', 'bad-sig')).toBe(false);
    expect(() =>
      assertValidReservationTransition(ReservationStatus.CANCELLED, ReservationStatus.CANCELLED)
    ).toThrow(/Invalid reservation status transition/);
    expect(() =>
      assertValidReservationTransition(ReservationStatus.REFUNDED, ReservationStatus.CANCELLED)
    ).toThrow(/Invalid reservation status transition/);
  });
});
