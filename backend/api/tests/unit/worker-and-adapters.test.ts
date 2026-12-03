import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import rateLimit from 'express-rate-limit';
import { paymentAdapter } from '../../src/integrations/payment.adapter';
import { emailAdapter } from '../../src/integrations/email.adapter';
import { mapsAdapter } from '../../src/integrations/maps.adapter';
import { hotelInventoryAdapter } from '../../src/integrations/inventory-sync.adapter';

describe('External Integration Adapters & Rate Limiting', () => {
  it('verifies SandboxPaymentAdapter createIntent, verifyPayment outcomes, refund, and healthCheck', async () => {
    const intent = await paymentAdapter.createIntent({
      reservationId: 'res-1',
      bookingReference: 'TS-2026-UNIT01',
      amount: '250.00',
      currency: 'USD',
      customerEmail: 'traveler@tripsphere.dev',
    });
    expect(intent.provider).toBe('sandbox');
    expect(intent.providerIntentId).toMatch(/^pi_sbx_/);

    const ok = await paymentAdapter.verifyPayment({ providerIntentId: intent.providerIntentId });
    expect(ok.status).toBe('SUCCEEDED');

    const declined = await paymentAdapter.verifyPayment({
      providerIntentId: intent.providerIntentId,
      simulateOutcome: 'FAILED',
    });
    expect(declined.status).toBe('FAILED');
    expect(declined.failureCode).toBe('SANDBOX_CARD_DECLINED');

    const timedOut = await paymentAdapter.verifyPayment({
      providerIntentId: intent.providerIntentId,
      paymentMethodToken: 'tok_timeout',
    });
    expect(timedOut.status).toBe('TIMED_OUT');

    const refund = await paymentAdapter.processRefund({
      providerReference: ok.providerReference,
      amount: '250.00',
      currency: 'USD',
      reason: 'Unit test',
    });
    expect(refund.status).toBe('SUCCEEDED');
    expect((await paymentAdapter.healthCheck()).healthy).toBe(true);
  });

  it('verifies Email, Maps, and Hotel Inventory adapters', async () => {
    const emailRes = await emailAdapter.sendEmail({
      to: 'traveler@tripsphere.dev',
      subject: 'Test',
      body: 'Hello',
    });
    expect(emailRes.delivered).toBe(true);
    expect(emailRes.mocked).toBe(true);
    expect((await emailAdapter.healthCheck()).healthy).toBe(true);

    const geo = await mapsAdapter.geocode('1-14-8 Nishi-Shinjuku, Tokyo, Japan');
    expect(geo.timezone).toBe('Asia/Tokyo');
    expect((await mapsAdapter.healthCheck()).healthy).toBe(true);

    const pms = await hotelInventoryAdapter.verifyExternalAvailability(
      'prop-1',
      'DLX-KING',
      '2026-12-10',
      '2026-12-12'
    );
    expect(pms.verified).toBe(true);
    expect((await hotelInventoryAdapter.healthCheck()).healthy).toBe(true);
  });

  it('enforces 429 rate-limit response when request threshold is exceeded', async () => {
    const testApp = express();
    testApp.use(
      rateLimit({
        windowMs: 60_000,
        max: 2,
        standardHeaders: true,
        legacyHeaders: false,
        message: { success: false, error: { code: 'RATE_LIMIT_EXCEEDED' } },
      })
    );
    testApp.get('/ping', (_req, res) => res.json({ ok: true }));

    expect((await request(testApp).get('/ping')).status).toBe(200);
    expect((await request(testApp).get('/ping')).status).toBe(200);
    const blocked = await request(testApp).get('/ping');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
