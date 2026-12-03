# TripSphere Codebase Guide (`CODEBASE.md`)

## 1. Project Overview
**TripSphere** is a modular, production-style travel search, hotel inventory, and reservation management platform built with clear separation of concerns across three runtime services:
1. **Frontend (`frontend/web`)**: Next.js (App Router, React, TypeScript, Tailwind CSS, Shadcn-style UI primitives, TanStack Query, React Hook Form, Zod, Recharts, Lucide icons).
2. **Core Business API & Worker (`backend/api`)**: Node.js + Express.js + TypeScript + Prisma ORM + PostgreSQL + Redis + BullMQ. This is the authoritative owner of users, authentication, properties, inventory, holds, reservations, payments, cancellations, refunds, itineraries, notifications, and audit logs.
3. **Pricing, Search & Analytics Engine (`backend/python-services`)**: Python 3 + FastAPI + Pydantic + SQLAlchemy (read-only / computation). Responsible for dynamic pricing, seasonal/occupancy rate calculation, tax & discount calculations, cancellation fee math, search ranking, recommendation scoring, and destination analytics.

## 2. Repository Structure
```text
Tripsphere/
├── frontend/
│   └── web/                      # Next.js 15 App Router web application
│       ├── app/                  # Public pages + role-based dashboards
│       ├── components/           # Reusable UI primitives, layout, cards, charts
│       ├── features/             # Domain feature views (search, booking, portals)
│       ├── hooks/                # Custom React & TanStack Query hooks
│       ├── lib/                  # API client, auth helpers, formatting utilities
│       ├── providers/            # QueryClientProvider, AuthProvider, ToastProvider
│       ├── services/             # Typed API resource clients
│       ├── types/                # Shared frontend TypeScript interfaces
│       ├── validations/          # Zod schemas for React Hook Form
│       └── tests/                # Vitest + RTL unit/component tests & Playwright E2E
├── backend/
│   ├── api/                      # Authoritative Express.js REST API & BullMQ workers
│   │   ├── prisma/               # Prisma schema, SQL migrations, seed script
│   │   └── src/
│   │       ├── config/           # Env validation, logger, Swagger, Redis, DB
│   │       ├── common/           # Error classes, HTTP responses, state machine, pagination
│   │       ├── middleware/       # Auth, RBAC, correlation ID, rate limiter, idempotency
│   │       ├── modules/          # 18 modular domain modules (auth..admin)
│   │       ├── queues/           # BullMQ queues, workers, dead-letter tracking
│   │       ├── integrations/     # Adapter interfaces + sandbox/mock providers
│   │       └── utils/            # Crypto, decimal money helpers, date-timezone utils
│   └── python-services/          # FastAPI processing service
│       ├── app/
│       │   ├── api/              # Versioned FastAPI routers (/internal/v1/...)
│       │   ├── core/             # Config, service-token auth, logging
│       │   ├── schemas/          # Pydantic v2 request/response models
│       │   ├── pricing/          # Decimal dynamic pricing, taxes, cancellation fees
│       │   ├── search/           # Ranking & availability aggregation
│       │   ├── recommendations/  # Personalized/contextual property scoring
│       │   └── analytics/        # Destination & occupancy analytics
│       └── tests/                # Pytest + HTTPX unit, boundary, and benchmark tests
├── infrastructure/
│   ├── docker/                   # Helper container scripts & configs
│   ├── nginx/                    # Reverse proxy & TLS termination configs
│   ├── monitoring/               # Health check & metrics scrape configs
│   └── scripts/                  # Backup, restore, and incident simulation scripts
├── docs/                         # Detailed domain docs, ER diagrams, incident reports
├── postman/                      # Postman v2.1 collection & environment
└── .github/workflows/            # CI/CD pipelines (lint, test, security, docker, deploy)
```

## 3. Architectural Boundaries
- **Frontend (`frontend/web`)** never connects directly to PostgreSQL or Redis. All state mutations and queries flow through `/api/v1/*` on the Express API.
- **Express API (`backend/api`)** owns all writes to PostgreSQL and coordinates BullMQ jobs via Redis. It invokes FastAPI over HTTP with an `X-Service-Token` header and strict timeouts, falling back gracefully if FastAPI is degraded.
- **FastAPI (`backend/python-services`)** never mutates reservation, hold, or payment tables. It performs deterministic `Decimal`-precision calculations, ranking, and analytics.

## 4. Shared Contracts & Conventions
- **Monetary Precision**: Stored in PostgreSQL as `NUMERIC(12, 2)` (Prisma `Decimal`), transported as normalized decimal strings or integer minor-unit/decimal JSON fields, and computed in Python using `decimal.Decimal` (`ROUND_HALF_UP`).
- **Timestamps & Dates**: All `createdAt`, `updatedAt`, `expiresAt` timestamps are UTC (`TIMESTAMPTZ`). Stay dates (`checkInDate`, `checkOutDate`, inventory `date`) are stored as calendar `DATE` values interpreted against the property's IANA `timezone` (e.g., `America/New_York`, `Europe/Paris`).
- **API Versioning**: All Express endpoints are prefixed with `/api/v1`. OpenAPI spec is served at `/api/docs` and `/api/docs.json`.
- **Error Envelope**: Standardized `{ success: false, error: { code, message, details?, requestId } }`.

## 5. Local Development Commands
### Backend API (`backend/api`)
```bash
cd backend/api
npm install
npx prisma generate
npx prisma migrate dev
npx prisma db seed
npm run dev        # Starts Express API on :4000
npm run worker     # Starts BullMQ background worker
npm test           # Runs Vitest unit/integration/concurrency suites
```

### Python FastAPI Service (`backend/python-services`)
```bash
cd backend/python-services
python -m venv .venv
# Activate venv, then:
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
pytest -v
```

### Frontend (`frontend/web`)
```bash
cd frontend/web
npm install
npm run dev        # Starts Next.js on :3000
npm run test       # Runs Vitest + React Testing Library
npm run test:e2e   # Runs Playwright E2E suite
```

### Full Stack via Docker Compose
```bash
docker compose up --build
```
