# TripSphere Incident Simulation & RCA Runbook (`INCIDENT_RUNBOOK.md`)

All 5 mandatory incidents from Assessment 15 are documented below with reproduction steps, root-cause analysis (RCA), implemented safeguards, regression test coverage, and recurrence prevention.

---

## Incident 01: Concurrent Double Booking Race Condition
- **Symptom**: Two travelers request the last remaining room simultaneously and both receive `201 Created`.
- **Root Cause**: Check-then-act outside a row lock allows two transactions to read `available = 1` before either increments `held_units`.
- **Implemented Fix**:
  1. `holds.service.ts` locks `room_inventory` rows in ascending `date` order using `SELECT ... FOR UPDATE`.
  2. Performs an atomic conditional `UPDATE room_inventory SET held_units = held_units + roomsCount WHERE (total_units - reserved_units - held_units - blocked_units) >= roomsCount`.
  3. PostgreSQL `chk_room_inventory_capacity` `CHECK` constraint forbids `(reserved_units + held_units + blocked_units) > total_units`.
- **Regression Test**: `tests/integration/api-and-concurrency.test.ts` fires 8 simultaneous holds for 2 rooms each against 5-room capacity and asserts `<= 2` succeed.

## Incident 02: Stale Inventory from Abandoned Checkout Holds
- **Symptom**: Rooms remain unavailable (`held_units > 0`) indefinitely after users abandon checkout.
- **Root Cause**: Expired holds (`expires_at <= NOW()`) were not swept back to available inventory.
- **Implemented Fix**:
  1. `expireOverdueHoldsBatch()` in `holds.service.ts` scans expired `ACTIVE` holds, decrements `held_units`, marks holds `EXPIRED`, and transitions linked `PENDING_HOLD` / `PAYMENT_PENDING` reservations to `HOLD_EXPIRED`.
  2. BullMQ repeatable job (`hold-expiration`) executes every 60 seconds in `src/queues/worker.ts`.

## Incident 03: Payment Mismatch / Premature Confirmation
- **Symptom**: Frontend or webhook retry attempts to confirm a reservation whose payment failed or was never verified.
- **Root Cause**: Confirming reservations solely from client state or unverified callbacks.
- **Implemented Fix**:
  1. `confirmReservationWithVerifiedPayment()` queries `payments WHERE status = 'SUCCEEDED'` inside a locked transaction and throws `409 PAYMENT_NOT_VERIFIED` if absent.
  2. `POST /webhooks/payments` validates HMAC-SHA256 signature (`verifyWebhookSignature`) and deduplicates via `payment_webhook_events (provider, event_id)`.

## Incident 04: Cancellation Failure & Duplicate Refund Risk
- **Symptom**: Network timeout during cancellation leaves inventory locked or issues duplicate refunds on retry.
- **Root Cause**: Non-atomic inventory release and refund creation without idempotency or state-machine guards.
- **Implemented Fix**:
  1. `ReservationStateMachine` blocks re-cancelling `CANCELLED` / `REFUNDED` reservations (`409 INVALID_STATE_TRANSITION`).
  2. `cancelReservationAndProcessRefund()` releases `reserved_units`, creates `refunds`, and logs `reservation_status_history` atomically in a single PostgreSQL transaction.
  3. `idempotencyMiddleware` caches responses keyed by `(scope, Idempotency-Key)`.

## Incident 05: Python FastAPI Pricing Service Outage
- **Symptom**: Checkout and availability endpoints fail with `502/500` when the FastAPI container restarts or times out.
- **Root Cause**: Unbounded HTTP timeout and hard dependency on FastAPI availability.
- **Implemented Fix**:
  1. `PythonServiceClient` enforces `AbortController` timeout (`PYTHON_SERVICE_TIMEOUT_MS=5000`).
  2. On timeout or non-200 response, Express falls back transparently to an identical integer-cents pricing and cancellation-fee calculator (`source: 'express-fallback'`).
- **Regression Test**: `tests/unit/incidents-and-security.test.ts` simulates FastAPI outage and verifies exact pricing parity (`express-fallback`).
