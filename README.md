# TripSphere — Travel Search, Hotel Inventory & Reservation Platform

TripSphere is a modular, production-style travel search, hotel inventory, and reservation management platform built with **Next.js (App Router)**, **Express.js + TypeScript + Prisma + PostgreSQL + Redis/BullMQ**, and **Python FastAPI**.

## Key Capabilities
- **Concurrency-Safe Inventory Engine**: PostgreSQL transactions with `SELECT ... FOR UPDATE` row locking in deterministic date order, atomic conditional updates, database `CHECK` constraints, and TTL-based hold expiration via BullMQ.
- **Validated Reservation State Machine**: Explicit status transitions (`PENDING_HOLD` -> `PAYMENT_PENDING` -> `CONFIRMED` -> `CANCELLED` / `REFUNDED`) with immutable `reservation_status_history`.
- **Sandbox Payment & Refund Pipeline**: Provider adapter abstraction, HMAC-SHA256 webhook signature verification, duplicate event deduplication, and server-side confirmation enforcement.
- **Python FastAPI Pricing & Ranking**: `Decimal`-precision seasonal rates, occupancy surge tiers, taxes, cancellation fees, multi-factor search ranking, and destination analytics.
- **Role-Based Portals**: Public marketplace + Traveler, Property Manager, Booking Support, and Platform Admin dashboards.

## Prerequisites
- Node.js 22+
- Python 3.11+
- PostgreSQL 16+
- Redis 7+ (optional for degraded dev fallback; required for BullMQ background workers)
- Docker & Docker Compose (for containerized stack)

## Quick Start (Local)
1. Copy `.env.example` to `.env` (and `backend/api/.env`).
2. **Express API & Database**:
   ```bash
   cd backend/api
   npm install
   npx prisma generate
   npx prisma migrate deploy
   npx prisma db seed
   npm run dev
   ```
3. **Python FastAPI Service**:
   ```bash
   cd backend/python-services
   python -m venv .venv
   .\.venv\Scripts\activate
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```
4. **Next.js Frontend**:
   ```bash
   cd frontend/web
   npm install
   npm run dev
   ```

## Demo Accounts (Seeded)
| Role | Email | Password |
| :--- | :--- | :--- |
| Traveler | `traveler@tripsphere.dev` | `Traveler@123!` |
| Property Manager | `manager@tripsphere.dev` | `Manager@123!` |
| Booking Support | `support@tripsphere.dev` | `Support@123!` |
| Platform Admin | `admin@tripsphere.dev` | `Admin@123!` |

## Documentation Index
- [CODEBASE.md](CODEBASE.md)
- [SYSTEM_DESIGN.md](SYSTEM_DESIGN.md)
- [DATABASE_DESIGN.md](DATABASE_DESIGN.md)
- [API_DOCUMENTATION.md](API_DOCUMENTATION.md)
- [TESTING.md](TESTING.md)
- [DEPLOYMENT.md](DEPLOYMENT.md)
- [INCIDENT_RUNBOOK.md](INCIDENT_RUNBOOK.md)
- [ASSESSMENT_TRACKER.md](ASSESSMENT_TRACKER.md)
