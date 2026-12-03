import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { RoleCode } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { createApp } from '../../src/app';
import { prisma } from '../../src/config/database';
import { hmacSha256 } from '../../src/utils/crypto';
import { env } from '../../src/config/env';
import { expireOverdueHoldsBatch } from '../../src/modules/holds/holds.service';
import { connectRedis, closeRedis, isRedisAvailable } from '../../src/config/redis';
import { hoursUntilCheckIn } from '../../src/utils/dates';

const app = createApp();
let dbReady = false;

describe('TripSphere End-to-End Integration, Security, Isolation & Concurrency Suite', () => {
  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbReady = true;
    } catch {
      dbReady = false;
    }
  });

  afterAll(async () => {
    await prisma.$disconnect().catch(() => {});
  });

  it('GET /health and GET /ready verify API and PostgreSQL connectivity', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');

    if (dbReady) {
      const readyRes = await request(app).get('/ready');
      expect(readyRes.status).toBe(200);
      expect(readyRes.body.dependencies.postgres).toBe('up');
    }
  });

  it('verifies Express-to-FastAPI live HTTP communication when FastAPI is running', async () => {
    if (!dbReady) return;
    const pyHealthy = await fetch(`${env.PYTHON_SERVICE_URL}/health`)
      .then((r) => r.ok)
      .catch(() => false);

    const propsRes = await request(app).get('/api/v1/properties?destination=tokyo');
    expect(propsRes.status).toBe(200);
    const prop = propsRes.body.data[0];

    const checkIn = new Date(Date.now() + 16 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 18 * 86400000).toISOString().slice(0, 10);

    const availRes = await request(app).get(
      `/api/v1/availability?propertyId=${prop.id}&checkInDate=${checkIn}&checkOutDate=${checkOut}&roomsCount=1&guestsCount=2`
    );
    expect(availRes.status).toBe(200);
    const quoteSource = availRes.body.data.rooms[0].ratePlans[0].quote.source;
    if (pyHealthy) {
      expect(quoteSource).toBe('python-fastapi');
    } else {
      expect(quoteSource).toBe('express-fallback');
    }
  });

  it('enforces refresh token rotation, reuse family revocation, and RBAC boundaries', async () => {
    if (!dbReady) return;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'traveler@tripsphere.dev', password: 'Traveler@123!' });
    expect(loginRes.status).toBe(200);

    const access1 = loginRes.body.data.tokens.accessToken;
    const refresh1 = loginRes.body.data.tokens.refreshToken;

    // RBAC check: Traveler cannot access Admin or Property creation endpoints
    const adminAttempt = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${access1}`);
    expect(adminAttempt.status).toBe(403);

    const propCreateAttempt = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${access1}`)
      .send({ name: 'Unauthorized Hotel' });
    expect(propCreateAttempt.status).toBe(403);

    // Refresh token rotation
    const rot1 = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh1 });
    expect(rot1.status).toBe(200);
    const refresh2 = rot1.body.data.tokens.refreshToken;
    expect(refresh2).not.toBe(refresh1);

    // Reusing old refresh1 triggers family revocation -> 401 TOKEN_REUSE_DETECTED
    const reuseAttempt = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh1 });
    expect(reuseAttempt.status).toBe(401);
    expect(reuseAttempt.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // Family revocation invalidates refresh2 as well
    const postRevoke = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refresh2 });
    expect(postRevoke.status).toBe(401);
  });

  it('enforces strict Seller (Property Manager) data isolation across properties, inventory, reservations, and guests', async () => {
    if (!dbReady) return;

    const managerRole = await prisma.role.findUnique({ where: { code: RoleCode.PROPERTY_MANAGER } });
    const passHash = await bcrypt.hash('Manager2@123!', 10);
    const mgr2User = await prisma.user.upsert({
      where: { email: 'manager2@tripsphere.dev' },
      update: {},
      create: {
        email: 'manager2@tripsphere.dev',
        passwordHash: passHash,
        firstName: 'Isolated',
        lastName: 'Manager',
        userRoles: { create: { roleId: managerRole!.id } },
      },
    });

    const mgr2Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'manager2@tripsphere.dev', password: 'Manager2@123!' });
    expect(mgr2Login.status).toBe(200);
    const mgr2Token = mgr2Login.body.data.tokens.accessToken;

    const propsRes = await request(app).get('/api/v1/properties?destination=tokyo');
    const mgr1Prop = propsRes.body.data[0];
    const mgr1Room = mgr1Prop.roomTypes[0];

    const editProp = await request(app)
      .patch(`/api/v1/properties/${mgr1Prop.id}`)
      .set('Authorization', `Bearer ${mgr2Token}`)
      .send({ name: 'Hijacked Hotel' });
    expect(editProp.status).toBe(403);

    const checkIn = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
    const readInv = await request(app)
      .get(`/api/v1/inventory?roomTypeId=${mgr1Room.id}&startDate=${checkIn}&endDate=${checkOut}`)
      .set('Authorization', `Bearer ${mgr2Token}`);
    expect(readInv.status).toBe(403);

    const [mineProps, managedRes, guestsRes, analyticsRes] = await Promise.all([
      request(app).get('/api/v1/properties?mine=true').set('Authorization', `Bearer ${mgr2Token}`),
      request(app).get('/api/v1/reservations?scope=managed').set('Authorization', `Bearer ${mgr2Token}`),
      request(app).get('/api/v1/guests').set('Authorization', `Bearer ${mgr2Token}`),
      request(app).get('/api/v1/analytics/overview').set('Authorization', `Bearer ${mgr2Token}`),
    ]);

    expect(mineProps.status).toBe(200);
    expect(mineProps.body.data).toHaveLength(0);
    expect(managedRes.status).toBe(200);
    expect(managedRes.body.data).toHaveLength(0);
    expect(guestsRes.status).toBe(200);
    expect(guestsRes.body.data).toHaveLength(0);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.kpis.totalProperties).toBe(0);
    expect(analyticsRes.body.data.kpis.activeHolds).toBe(0);

    const seededRes = await prisma.reservation.findFirst({ where: { propertyId: mgr1Prop.id } });
    if (seededRes) {
      const idorRes = await request(app)
        .get(`/api/v1/reservations/${seededRes.id}`)
        .set('Authorization', `Bearer ${mgr2Token}`);
      expect(idorRes.status).toBe(403);
    }

    expect(mgr2User.email).toBe('manager2@tripsphere.dev');
  });

  it('prevents overbooking under simultaneous concurrent hold requests and releases expired holds', async () => {
    if (!dbReady) return;

    const t1Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'traveler@tripsphere.dev', password: 'Traveler@123!' });
    const t2Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'traveler2@tripsphere.dev', password: 'Traveler@123!' });

    const token1 = t1Login.body.data.tokens.accessToken;
    const token2 = t2Login.body.data.tokens.accessToken;

    const propsRes = await request(app).get('/api/v1/properties?destination=tokyo');
    const prop = propsRes.body.data[0];
    const detailRes = await request(app).get(`/api/v1/properties/${prop.id}`);
    const execRoom = detailRes.body.data.roomTypes.find((r: { code: string }) => r.code === 'EXEC-SUITE');
    const ratePlan = execRoom.ratePlans[0];

    const checkIn = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 22 * 86400000).toISOString().slice(0, 10);

    const concurrentCalls = Array.from({ length: 8 }).map((_, idx) =>
      request(app)
        .post('/api/v1/holds')
        .set('Authorization', `Bearer ${idx % 2 === 0 ? token1 : token2}`)
        .send({
          propertyId: prop.id,
          roomTypeId: execRoom.id,
          ratePlanId: ratePlan.id,
          checkInDate: checkIn,
          checkOutDate: checkOut,
          roomsCount: 2,
          guestsCount: 2,
        })
    );

    const results = await Promise.all(concurrentCalls);
    const successes = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);

    expect(successes.length).toBeLessThanOrEqual(2);
    expect(successes.length + conflicts.length).toBe(8);

    if (successes.length > 0) {
      const firstHoldId = successes[0].body.data.hold.id;
      await prisma.inventoryHold.update({
        where: { id: firstHoldId },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      const swept = await expireOverdueHoldsBatch();
      expect(swept).toBeGreaterThanOrEqual(1);
      const expiredHold = await prisma.inventoryHold.findUnique({ where: { id: firstHoldId } });
      expect(expiredHold?.status).toBe('EXPIRED');
    }

    for (let i = 1; i < successes.length; i++) {
      const s = successes[i];
      const idx = results.indexOf(s);
      await request(app)
        .delete(`/api/v1/holds/${s.body.data.hold.id}`)
        .set('Authorization', `Bearer ${idx % 2 === 0 ? token1 : token2}`);
    }
  });

  it('enforces IDOR protection, concurrent webhook idempotency, and refund idempotency', async () => {
    if (!dbReady) return;

    const t1Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'traveler@tripsphere.dev', password: 'Traveler@123!' });
    const t2Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'traveler2@tripsphere.dev', password: 'Traveler@123!' });
    const token1 = t1Login.body.data.tokens.accessToken;
    const token2 = t2Login.body.data.tokens.accessToken;

    const propsRes = await request(app).get('/api/v1/properties?destination=paris');
    const prop = propsRes.body.data[0];
    const detailRes = await request(app).get(`/api/v1/properties/${prop.id}`);
    const room = detailRes.body.data.roomTypes[0];
    const ratePlan = room.ratePlans[0];

    const checkIn = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

    const idemHoldKey = `test-hold-${Date.now()}`;
    const h1 = await request(app)
      .post('/api/v1/holds')
      .set('Authorization', `Bearer ${token1}`)
      .set('Idempotency-Key', idemHoldKey)
      .send({
        propertyId: prop.id,
        roomTypeId: room.id,
        ratePlanId: ratePlan.id,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        roomsCount: 1,
        guestsCount: 2,
      });
    expect(h1.status).toBe(201);

    const h1Replay = await request(app)
      .post('/api/v1/holds')
      .set('Authorization', `Bearer ${token1}`)
      .set('Idempotency-Key', idemHoldKey)
      .send({
        propertyId: prop.id,
        roomTypeId: room.id,
        ratePlanId: ratePlan.id,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        roomsCount: 1,
        guestsCount: 2,
      });
    expect(h1Replay.status).toBe(201);
    expect(h1Replay.body.data.hold.id).toBe(h1.body.data.hold.id);

    const idorHold = await request(app)
      .get(`/api/v1/holds/${h1.body.data.hold.id}`)
      .set('Authorization', `Bearer ${token2}`);
    expect(idorHold.status).toBe(403);

    const resCreate = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        holdId: h1.body.data.hold.id,
        primaryGuest: {
          firstName: 'Elena',
          lastName: 'Vance',
          email: 'traveler@tripsphere.dev',
        },
      });
    expect(resCreate.status).toBe(201);
    const reservationId = resCreate.body.data.id;

    const prematureConfirm = await request(app)
      .post(`/api/v1/reservations/${reservationId}/confirm`)
      .set('Authorization', `Bearer ${token1}`);
    expect(prematureConfirm.status).toBe(409);

    const intentRes = await request(app)
      .post('/api/v1/payments/intents')
      .set('Authorization', `Bearer ${token1}`)
      .send({ reservationId });
    expect(intentRes.status).toBe(201);
    const paymentId = intentRes.body.data.payment.id;
    const providerIntentId = intentRes.body.data.payment.providerIntentId;

    const webhookPayload = JSON.stringify({
      eventId: `evt_${Date.now()}`,
      eventType: 'payment.succeeded',
      providerIntentId,
    });
    const sig = hmacSha256(webhookPayload, env.PAYMENT_WEBHOOK_SECRET);

    const [wh1, wh2] = await Promise.all([
      request(app)
        .post('/api/v1/webhooks/payments')
        .set('Content-Type', 'application/json')
        .set('X-Webhook-Signature', `sha256=${sig}`)
        .send(webhookPayload),
      request(app)
        .post('/api/v1/webhooks/payments')
        .set('Content-Type', 'application/json')
        .set('X-Webhook-Signature', `sha256=${sig}`)
        .send(webhookPayload),
    ]);
    expect(wh1.status).toBe(200);
    expect(wh2.status).toBe(200);

    const captureTxCount = await prisma.paymentTransaction.count({
      where: { paymentId, transactionType: 'CAPTURE' },
    });
    expect(captureTxCount).toBe(1);

    const cancelKey = `cancel-${reservationId}`;
    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/api/v1/reservations/${reservationId}/cancel`)
        .set('Authorization', `Bearer ${token1}`)
        .set('Idempotency-Key', cancelKey)
        .send({ reason: 'Idempotent cancellation test' }),
      request(app)
        .post(`/api/v1/reservations/${reservationId}/cancel`)
        .set('Authorization', `Bearer ${token1}`)
        .send({ reason: 'Duplicate concurrent cancellation test' }),
    ]);

    expect([c1.status, c2.status].sort()).toEqual([200, 409]);

    const cReplay = await request(app)
      .post(`/api/v1/reservations/${reservationId}/cancel`)
      .set('Authorization', `Bearer ${token1}`)
      .set('Idempotency-Key', cancelKey)
      .send({ reason: 'Idempotent cancellation test' });
    expect(cReplay.status).toBe(c1.status);

    const refundCount = await prisma.refund.count({ where: { reservationId } });
    expect(refundCount).toBe(1);
  });

  it('enforces PostgreSQL CHECK constraints, tokenized password reset, OpenAPI docs, and secondary API modules', async () => {
    if (!dbReady) return;

    // 1. OpenAPI spec contains documented paths
    const docsRes = await request(app).get('/api/docs.json');
    expect(docsRes.status).toBe(200);
    expect(Object.keys(docsRes.body.paths).length).toBeGreaterThanOrEqual(25);

    // 2. Database CHECK constraint rejects over-allocated inventory on raw SQL bypass
    const anyInv = await prisma.roomInventory.findFirst();
    expect(anyInv).toBeTruthy();
    await expect(
      prisma.$executeRaw`
        UPDATE room_inventory
        SET held_units = total_units + 5
        WHERE id = ${anyInv!.id}::uuid
      `
    ).rejects.toThrow(/chk_room_inventory_capacity/);

    // 3. Tokenized password reset flow (request token -> reset -> old token rejected -> login with new password)
    const regEmail = `pwreset_${Date.now()}@tripsphere.dev`;
    await request(app).post('/api/v1/auth/register').send({
      email: regEmail,
      password: 'OldPassword1!',
      firstName: 'Reset',
      lastName: 'User',
    });

    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: regEmail });
    expect(forgotRes.status).toBe(200);
    const sandboxToken = forgotRes.body.data.sandboxToken;
    expect(sandboxToken).toBeTruthy();

    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: sandboxToken, newPassword: 'NewPassword2!' });
    expect(resetRes.status).toBe(200);

    // Token is single-use
    const replayReset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: sandboxToken, newPassword: 'NewPassword3!' });
    expect(replayReset.status).toBe(401);

    const newLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: regEmail, password: 'NewPassword2!' });
    expect(newLogin.status).toBe(200);
    const userToken = newLogin.body.data.tokens.accessToken;

    // 4. Destinations, Recommendations, Itineraries, Notifications & Admin Config endpoints
    const [destRes, recRes, itinCreate] = await Promise.all([
      request(app).get('/api/v1/destinations/tokyo'),
      request(app).get('/api/v1/analytics/recommendations'),
      request(app)
        .post('/api/v1/itineraries')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ title: 'Winter Escape', destination: 'Tokyo' }),
    ]);
    expect(destRes.status).toBe(200);
    expect(recRes.status).toBe(200);
    expect(itinCreate.status).toBe(201);

    const itinGet = await request(app)
      .get(`/api/v1/itineraries/${itinCreate.body.data.id}`)
      .set('Authorization', `Bearer ${userToken}`);
    expect(itinGet.status).toBe(200);

    // 5. Admin configs, payments, job failures, and system health
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@tripsphere.dev', password: 'Admin@123!' });
    const adminToken = adminLogin.body.data.tokens.accessToken;

    const [cfgPut, cfgGet, payGet, failGet, healthGet] = await Promise.all([
      request(app)
        .put('/api/v1/admin/configs')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ key: 'test.audit_flag', value: { enabled: true }, description: 'Audit flag' }),
      request(app).get('/api/v1/admin/configs').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/payments').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/job-failures').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/system-health').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(cfgPut.status).toBe(200);
    expect(cfgGet.status).toBe(200);
    expect(payGet.status).toBe(200);
    expect(failGet.status).toBe(200);
    expect(healthGet.status).toBe(200);

    // 6. Verify SQLAlchemy portfolio analytics endpoint on FastAPI directly if running
    const pyPortfolio = await fetch(`${env.PYTHON_SERVICE_URL}/internal/v1/analytics/portfolio`, {
      headers: { 'X-Service-Token': env.PYTHON_SERVICE_TOKEN },
    }).catch(() => null);
    if (pyPortfolio && pyPortfolio.ok) {
      const pyJson = (await pyPortfolio.json()) as { source: string; activeProperties: number };
      expect(pyJson.source).toBe('sqlalchemy-postgresql');
      expect(pyJson.activeProperties).toBeGreaterThanOrEqual(4);
    }

    // 7. Prometheus /metrics endpoint returns live gauges & counters
    const metricsRes = await request(app).get('/metrics');
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.text).toContain('tripsphere_postgres_up 1');
  });

  it('validates partial overlapping date ranges, checkout-date adjacency, timezone boundaries, and payment-failure hold release', async () => {
    if (!dbReady) return;

    const t1Login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'traveler@tripsphere.dev', password: 'Traveler@123!' });
    const token1 = t1Login.body.data.tokens.accessToken;

    const propsRes = await request(app).get('/api/v1/properties?destination=bali');
    const prop = propsRes.body.data[0];
    const detailRes = await request(app).get(`/api/v1/properties/${prop.id}`);
    // Two-Bedroom River Residence has totalRooms = 3
    const riverRoom = detailRes.body.data.roomTypes.find((r: { code: string }) => r.code === 'RIVER-TWO-BR');
    const ratePlan = riverRoom.ratePlans[0];

    const d1 = new Date(Date.now() + 25 * 86400000).toISOString().slice(0, 10);
    const d2 = new Date(Date.now() + 27 * 86400000).toISOString().slice(0, 10);
    const d3 = new Date(Date.now() + 28 * 86400000).toISOString().slice(0, 10);
    const d4 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

    // 1. Hold all 3 units for [d1, d3)
    const holdAll = await request(app)
      .post('/api/v1/holds')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        propertyId: prop.id,
        roomTypeId: riverRoom.id,
        ratePlanId: ratePlan.id,
        checkInDate: d1,
        checkOutDate: d3,
        roomsCount: 3,
        guestsCount: 4,
      });
    expect(holdAll.status).toBe(201);

    // 2. Overlapping range [d2, d4) must fail with 409 (overlaps night d2)
    const overlapFail = await request(app)
      .post('/api/v1/holds')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        propertyId: prop.id,
        roomTypeId: riverRoom.id,
        ratePlanId: ratePlan.id,
        checkInDate: d2,
        checkOutDate: d4,
        roomsCount: 1,
        guestsCount: 2,
      });
    expect(overlapFail.status).toBe(409);

    // 3. Adjacent non-overlapping checkout boundary [d3, d4) must SUCCEED
    const adjacentOk = await request(app)
      .post('/api/v1/holds')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        propertyId: prop.id,
        roomTypeId: riverRoom.id,
        ratePlanId: ratePlan.id,
        checkInDate: d3,
        checkOutDate: d4,
        roomsCount: 1,
        guestsCount: 2,
      });
    expect(adjacentOk.status).toBe(201);

    // Release holdAll so we can test payment-failure release cleanly
    await request(app)
      .delete(`/api/v1/holds/${holdAll.body.data.hold.id}`)
      .set('Authorization', `Bearer ${token1}`);

    // 4. Payment failure releases held_units back to 0 so inventory can be re-booked
    const resFromAdj = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        holdId: adjacentOk.body.data.hold.id,
        primaryGuest: { firstName: 'Elena', lastName: 'Vance', email: 'traveler@tripsphere.dev' },
      });
    expect(resFromAdj.status).toBe(201);

    const intentRes = await request(app)
      .post('/api/v1/payments/intents')
      .set('Authorization', `Bearer ${token1}`)
      .send({ reservationId: resFromAdj.body.data.id });
    expect(intentRes.status).toBe(201);

    const failPay = await request(app)
      .post(`/api/v1/payments/${intentRes.body.data.payment.id}/verify`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ simulateOutcome: 'FAILED' });
    expect(failPay.status).toBe(200);
    expect(failPay.body.data.payment.status).toBe('FAILED');
    expect(failPay.body.data.reservation.status).toBe('PAYMENT_FAILED');

    // All 3 units must now be free again for [d3, d4)
    const rebookAfterFail = await request(app)
      .post('/api/v1/holds')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        propertyId: prop.id,
        roomTypeId: riverRoom.id,
        ratePlanId: ratePlan.id,
        checkInDate: d3,
        checkOutDate: d4,
        roomsCount: 3,
        guestsCount: 4,
      });
    expect(rebookAfterFail.status).toBe(201);
    await request(app)
      .delete(`/api/v1/holds/${rebookAfterFail.body.data.hold.id}`)
      .set('Authorization', `Bearer ${token1}`);

    // 5. Timezone boundary check (Asia/Tokyo is 14 hours ahead of America/New_York)
    const targetDate = new Date(Date.now() + 3 * 86400000);
    const refNow = new Date();
    const hrsTokyo = hoursUntilCheckIn(targetDate, '15:00', 'Asia/Tokyo', refNow);
    const hrsNewYork = hoursUntilCheckIn(targetDate, '15:00', 'America/New_York', refNow);
    expect(hrsNewYork - hrsTokyo).toBeCloseTo(14, 0);

    // 6. Redis cache hit & invalidation when Redis is available (e.g., GitHub Actions)
    const redisConnected = await connectRedis();
    if (redisConnected && isRedisAvailable()) {
      const readyWithRedis = await request(app).get('/ready');
      expect(readyWithRedis.body.dependencies.redis).toBe('up');
      await request(app).get('/api/v1/properties?destination=tokyo');
      const cachedRes = await request(app).get('/api/v1/properties?destination=tokyo');
      expect(cachedRes.headers['x-cache']).toBe('HIT');
      await closeRedis();
    }
  });
});
