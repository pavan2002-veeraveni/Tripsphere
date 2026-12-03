# TripSphere System Design (`SYSTEM_DESIGN.md`)

## 1. Architecture Overview
TripSphere follows a multi-service modular architecture anchored on PostgreSQL as the single source of truth for transactional booking state, Redis for volatile coordination/caching/queues, Express.js as the authoritative business API, FastAPI as the stateless computation/ranking engine, and Next.js App Router as the unified traveler and operations web client.

```mermaid
flowchart LR
    User["Traveler / Manager / Support / Admin"] --> Nginx["Nginx Reverse Proxy (HTTPS)"]
    Nginx --> Web["Next.js Frontend (:3000)"]
    Nginx --> API["Express.js Core API (:4000)"]
    API --> PG[("PostgreSQL 16 (Authoritative DB)")]
    API --> Redis[("Redis 7 (Cache / Rate Limit / BullMQ)")]
    API -->|"X-Service-Token + Timeout"| Py["FastAPI Processing Service (:8000)"]
    Py -.->|"Read-Only Analytics Queries"| PG
    Worker["BullMQ Background Worker"] --> Redis
    Worker --> PG
    API --> Adapters["External Adapters (Sandbox Payment, Mock SMTP, Mock Maps, Mock PMS)"]
```

## 2. Service Boundaries & Ownership
| Component | Responsibility | Data Ownership |
| :--- | :--- | :--- |
| **Next.js Frontend** | SSR/CSR UI, search UX, checkout flow, role dashboards | Client UI state & TanStack Query cache only |
| **Express.js API** | Auth/RBAC, inventory holds, reservation state machine, payments, refunds, audit logs | **Exclusive write owner** of all PostgreSQL business tables |
| **BullMQ Worker** | Hold expiration, outbox/email dispatch, payment reconciliation, cache refresh, cleanup | Writes job delivery logs & triggers transactional transitions via domain services |
| **FastAPI Service** | Dynamic pricing, seasonal/occupancy rates, taxes, cancellation fees, search ranking, recommendations | Stateless compute + read-only analytics access |
| **PostgreSQL** | ACID transactions, row locks (`SELECT FOR UPDATE`), constraints, audit & payment ledger | Single source of truth |
| **Redis** | Search response caching, rate-limit counters, BullMQ queues | Ephemeral / derived state only |

## 3. Critical Flows

### 3.1 Authentication & Authorization Flow
1. User registers (`POST /api/v1/auth/register`) or logs in (`POST /api/v1/auth/login`). Passwords are hashed with **bcryptjs** (cost 12) or Argon2id and validated against complexity rules.
2. Express issues a short-lived **JWT Access Token** (15m) and a cryptographically random **Refresh Token** whose SHA-256 hash is persisted in `refresh_tokens` along with `familyId` and `sessionId`.
3. Refresh (`POST /api/v1/auth/refresh`) rotates the refresh token atomically: old token is marked `revokedAt`, new token is issued in the same family. Reuse of an already-revoked token triggers **family revocation** to defeat token theft.
4. RBAC (`TRAVELER`, `PROPERTY_MANAGER`, `BOOKING_SUPPORT`, `PLATFORM_ADMIN`) and resource-level ownership (`reservation.userId === req.user.id`, `property_staff` membership) are enforced server-side on every protected endpoint.

### 3.2 Inventory Consistency & Hold-to-Reservation Flow
1. Traveler requests `POST /api/v1/holds` with `propertyId`, `roomTypeId`, `ratePlanId`, `checkInDate`, `checkOutDate`, `roomsCount`, and an `Idempotency-Key` header.
2. Inside a `READ COMMITTED` / `REPEATABLE READ` PostgreSQL transaction, Express sorts the requested stay dates `[checkInDate, checkOutDate)` deterministically to prevent deadlocks and locks the corresponding `room_inventory` rows using `SELECT ... FOR UPDATE`.
3. For every night, Express verifies: `totalUnits - reservedUnits - heldUnits - blockedUnits >= roomsCount` and `!isClosed`.
4. Express atomically increments `heldUnits` on each `room_inventory` night row and inserts an `inventory_holds` record with `status = 'ACTIVE'` and `expiresAt = NOW() + HOLD_TTL_MINUTES`.
5. When creating a reservation (`POST /api/v1/reservations`), the active, unexpired hold owned by the caller is converted into a `reservations` record (`PENDING_HOLD` -> `PAYMENT_PENDING`).
6. Sandbox payment confirmation (`POST /api/v1/payments/:id/verify` or verified `POST /api/v1/webhooks/payments`) executes inside a transaction:
   - Verifies provider HMAC signature and payment status (`SUCCEEDED`).
   - Transitions reservation to `CONFIRMED`, updates hold to `CONVERTED`, and atomically moves `heldUnits` -> `reservedUnits` on each night's `room_inventory`.
7. If payment fails (`FAILED`), hold is released (`heldUnits` decremented) and reservation moves to `PAYMENT_FAILED`.
8. A recurring BullMQ job (`expire-holds`) scans `inventory_holds WHERE status = 'ACTIVE' AND expires_at <= NOW()` and atomically decrements `heldUnits`, marks holds `EXPIRED`, and updates any linked `PENDING_HOLD` / `PAYMENT_PENDING` reservations to `HOLD_EXPIRED`.

### 3.3 Reservation State Machine
Valid transitions enforced by `ReservationStateMachine`:
- `PENDING_HOLD` -> `PAYMENT_PENDING` | `HOLD_EXPIRED` | `CANCELLED`
- `PAYMENT_PENDING` -> `CONFIRMED` | `PAYMENT_FAILED` | `HOLD_EXPIRED` | `CANCELLED`
- `CONFIRMED` -> `COMPLETED` | `CANCELLATION_REQUESTED` | `CANCELLED`
- `CANCELLATION_REQUESTED` -> `CANCELLED` | `CONFIRMED`
- `CANCELLED` -> `REFUND_PENDING` | `PARTIALLY_REFUNDED` | `REFUNDED`
- `REFUND_PENDING` -> `PARTIALLY_REFUNDED` | `REFUNDED`

Every transition appends an immutable row to `reservation_status_history` with `actorId`, `reason`, and `metadata`.

### 3.4 Cancellation & Refund Flow
1. Traveler or Support Agent calls `POST /api/v1/reservations/:id/cancel`.
2. Express fetches the property's `cancellation_policies` rule and calls FastAPI (`/internal/v1/pricing/cancellation-fee`) — with a local Decimal fallback if FastAPI times out — to compute `cancellationFee` and `refundableAmount` based on hours until check-in in the property's timezone.
3. Inside a transaction, Express releases `reservedUnits` back to available inventory, transitions reservation to `CANCELLED` (or `REFUND_PENDING` if payment was captured), and creates a `refunds` record if `refundableAmount > 0`.
4. Refund execution processes through the `PaymentProviderAdapter` and updates `refunds.status` (`PENDING` -> `PROCESSING` -> `SUCCEEDED` / `FAILED`) and reservation status (`REFUNDED` or `PARTIALLY_REFUNDED`).

## 4. Caching, Queues & Failure Handling
- **Redis Caching**: Search responses and destination summaries are cached with short TTLs (60–300s) and explicitly invalidated when property, rate plan, or inventory updates occur.
- **BullMQ Queues**: `hold-expiration`, `notifications`, `payment-reconciliation`, `cache-maintenance`, `idempotency-cleanup`. Configured with exponential backoff (3–5 attempts). Exhausted jobs are recorded in PostgreSQL `background_job_failures` for admin inspection and replay.
- **Idempotency**: Mutating endpoints (`POST /holds`, `POST /reservations`, `POST /payments/intents`, `POST /refunds`, `POST /webhooks/payments`) inspect `idempotency_keys` (scoped by user/provider + key + request hash) to prevent duplicate execution on retries.
- **Service-to-Service Resilience**: Express wraps FastAPI calls with a strict timeout (`PYTHON_SERVICE_TIMEOUT_MS=5000`) and shared token authentication (`X-Service-Token`). Deterministic local fallback calculators ensure checkout never deadlocks if FastAPI is restarting.

## 5. Security Architecture
- Helmet security headers, strict CORS origin allowlist, JSON body size limits (`1mb`), Redis-backed rate limiting (stricter on `/auth/*` and `/payments/*`).
- Zod schema validation on all `body`, `query`, and `params`.
- Prisma parameterized queries prevent SQL injection; no raw string interpolation.
- Sensitive fields (`passwordHash`, `tokenHash`, `cardNumber`, `cvv`) are never stored (card PAN/CVV) or never serialized in responses/logs.
- Immutable `audit_logs` capture security-sensitive actions (role changes, property edits, cancellations, refunds, config updates) with correlation `requestId`.
