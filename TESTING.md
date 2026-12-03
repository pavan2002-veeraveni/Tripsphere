# TripSphere Testing Strategy & Results (`TESTING.md`)

## 1. Automated Test Layers
| Layer | Tooling | Scope | Command |
| :--- | :--- | :--- | :--- |
| **Express Unit & Incident Regression** | Vitest | State machine, money cents math, date/timezone helpers, HMAC webhook verification, incident regressions | `cd backend/api && npm run test:unit` |
| **Express API, RBAC & Concurrency** | Vitest + Supertest | Registration, login, IDOR prevention, idempotency keys, simultaneous competing hold requests, webhook deduplication, cancellation & refund | `cd backend/api && npm run test:integration` |
| **Python FastAPI Pricing & Ranking** | Pytest + TestClient | Decimal precision, seasonal/occupancy multipliers, cancellation fee boundaries, service-token auth, ranking, 1,000-quote benchmark | `cd backend/python-services && pytest -v` |
| **Frontend Components & Schemas** | Vitest + React Testing Library | PropertyCard rendering, loading/error StateFeedback, Zod form validations | `cd frontend/web && npm test` |
| **End-to-End Browser Journey** | Playwright | Register → Search → Property → Hold → Sandbox Payment → Confirmation → Cancel → Verify Refund | `cd frontend/web && npm run test:e2e` |

## 2. Running All Verification Suites
1. Python tests:
   `backend/python-services/.venv/Scripts/pytest.exe -v`
2. Backend unit tests:
   `cd backend/api && npm run test:unit && npm run build`
3. Backend integration & concurrency tests (requires running PostgreSQL with migrations & seed applied):
   `cd backend/api && npm run test:integration`
4. Frontend unit tests & production build:
   `cd frontend/web && npm test && npm run build`

## 3. Verified Session Execution Results
The following checks were executed and verified in this workspace:
- **Express Unit & Incident Regression (`backend/api`: `npm run test:unit`)**: 2 files, 7 tests passed (state machine, integer-cents money math, calendar dates, HMAC verification, FastAPI outage fallback).
- **Live PostgreSQL 18 Migration, Seed & Concurrency Suite (`backend/api`: `npx prisma migrate deploy`, `npx prisma db seed`, `npm run test:integration`)**: 1 file, 3 integration/concurrency tests passed against live PostgreSQL 18 (8-way concurrent overbooking test, IDOR 403 enforcement, idempotency replay, payment verification gate, webhook signature + deduplication, cancellation + sandbox refund).
- **Python FastAPI Suite (`backend/python-services`: `pytest -v`)**: 2 files, 8 tests passed (Decimal seasonal/occupancy pricing, cancellation fee boundary cases, 1,000-quote benchmark, service-token auth, search ranking, recommendations, destination analytics).
- **Frontend Component & Validation Suite (`frontend/web`: `npm test` + `npm run lint` + `npm run build`)**: 1 file, 3 tests passed; `tsc --noEmit` and `next build` (13 routes) succeeded with 0 errors.
- **Not Executed Live in Workspace**: Playwright E2E (`frontend/web/tests/e2e/booking-journey.spec.ts`) and `docker compose up --build` (Docker CLI is not available in this environment).

## 4. Known Limitations & Mocked Integrations
- **Sandbox Payment Adapter**: Deterministic token-based sandbox (`src/integrations/payment.adapter.ts`), no real card processing.
- **Email Delivery**: `MockSmtpEmailAdapter` logs emails cleanly (`src/integrations/email.adapter.ts`).
- **Maps / Geocoding**: `MockMapsAdapter` uses deterministic city coordinates (`src/integrations/maps.adapter.ts`).
- **External PMS Inventory Sync**: `MockHotelInventoryAdapter` simulates external PMS reconciliation (`src/integrations/inventory-sync.adapter.ts`).
- **Redis Optional Fallback**: When Redis is absent locally, BullMQ background workers do not run, and email notifications fall back to inline mock SMTP dispatch.
