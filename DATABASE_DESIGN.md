# TripSphere Database Design (`DATABASE_DESIGN.md`)

## 1. Overview
PostgreSQL 16 serves as TripSphere's authoritative relational data store, managed via **Prisma ORM** and versioned SQL migrations in `backend/api/prisma/migrations/`.

Key design guarantees:
- **UUID Primary Keys**: All entities use UUID v4 (`@db.Uuid`) to prevent enumerable IDs and simplify distributed logging.
- **Exact Monetary Precision**: All currency amounts use `NUMERIC(12, 2)` and rates/multipliers use `NUMERIC(6, 4)` or `NUMERIC(5, 2)`. Floating-point types are prohibited for financial columns.
- **Consistent UTC Timestamps**: System audit, session, hold expiration, and payment timestamps use `TIMESTAMPTZ`.
- **Calendar Date Inventory**: Stay dates (`check_in_date`, `check_out_date`, `room_inventory.date`) use PostgreSQL `DATE` interpreted against the parent `properties.timezone` IANA string.
- **Database-Level Invariants**: Explicit `CHECK` constraints enforce `total_units >= 0`, `reserved_units >= 0`, `held_units >= 0`, `blocked_units >= 0`, `(reserved_units + held_units + blocked_units) <= total_units`, and `check_out_date > check_in_date`.

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : granted_to
    roles ||--o{ role_permissions : includes
    permissions ||--o{ role_permissions : assigned_to
    users ||--o{ sessions : opens
    sessions ||--o{ refresh_tokens : issues

    destinations ||--o{ properties : hosts
    addresses ||--o{ properties : locates
    properties ||--o{ property_images : displays
    properties ||--o{ property_amenities : offers
    amenities ||--o{ property_amenities : tagged_on
    properties ||--o{ property_staff : managed_by
    users ||--o{ property_staff : staffs

    properties ||--o{ room_types : contains
    properties ||--o{ cancellation_policies : defines
    room_types ||--o{ room_amenities : offers
    amenities ||--o{ room_amenities : tagged_on_room
    room_types ||--o{ room_images : displays
    room_types ||--o{ room_inventory : tracks_daily
    room_types ||--o{ rate_plans : priced_by
    cancellation_policies ||--o{ rate_plans : governs
    rate_plans ||--o{ seasonal_rates : adjusts

    users ||--o{ inventory_holds : places
    room_types ||--o{ inventory_holds : locks
    rate_plans ||--o{ inventory_holds : quotes
    inventory_holds ||--o| reservations : converts_to
    itineraries ||--o{ reservations : groups
    users ||--o{ reservations : owns
    properties ||--o{ reservations : fulfills
    reservations ||--o{ reservation_rooms : books
    reservations ||--o{ reservation_guests : lists
    guests ||--o{ reservation_guests : stays_in
    reservations ||--o{ reservation_status_history : audits

    reservations ||--o{ payments : paid_by
    payments ||--o{ payment_transactions : records
    reservations ||--o{ refunds : refunded_via
    payments ||--o{ refunds : reverses

    users ||--o{ notifications : receives
    notification_templates ||--o{ notifications : formats
    notifications ||--o{ notification_delivery_logs : tracks
    users ||--o{ audit_logs : triggers
```

## 3. Entity Groups (35 Tables)
1. **Identity & Access**: `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `sessions`, `refresh_tokens`
2. **Property Management**: `destinations`, `addresses`, `amenities`, `properties`, `property_images`, `property_amenities`, `property_staff`
3. **Room & Pricing**: `room_types`, `room_amenities`, `room_images`, `room_inventory`, `cancellation_policies`, `rate_plans`, `seasonal_rates`
4. **Reservations & Holds**: `inventory_holds`, `itineraries`, `reservations`, `reservation_rooms`, `guests`, `reservation_guests`, `reservation_status_history`
5. **Payments & Refunds**: `payments`, `payment_transactions`, `refunds`, `payment_webhook_events`
6. **Notifications**: `notification_templates`, `notifications`, `notification_delivery_logs`
7. **Operations**: `audit_logs`, `idempotency_keys`, `background_job_failures`, `system_configurations`

## 4. Key Constraints & Indexes
- `room_inventory (room_type_id, date)` unique composite index supports O(log N) row locking via `SELECT ... FOR UPDATE`.
- `chk_room_inventory_capacity`: `CHECK (total_units >= 0 AND reserved_units >= 0 AND held_units >= 0 AND blocked_units >= 0 AND (reserved_units + held_units + blocked_units) <= total_units)` guarantees zero negative availability or overbooking at the storage engine level.
- `inventory_holds (status, expires_at)` index allows rapid expired-hold sweeps by BullMQ workers.
- `payment_webhook_events (provider, event_id)` unique index ensures idempotent webhook ingestion.
- `idempotency_keys (scope, key)` unique index prevents duplicate holds, reservations, payments, and refunds on client retries.

## 5. Migration Strategy
- Schema changes originate in `backend/api/prisma/schema.prisma`.
- Production deployments apply immutable versioned SQL migrations (`npx prisma migrate deploy`) before starting API or worker containers.
- Post-Prisma custom `CHECK` constraints are appended directly into the initial migration SQL (`prisma/migrations/20261203000000_init/migration.sql`) so every fresh database receives full relational and domain-invariant protection.
