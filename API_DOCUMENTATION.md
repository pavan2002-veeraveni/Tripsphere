# TripSphere API Documentation (`API_DOCUMENTATION.md`)

**Base URL**: `http://localhost:4000/api/v1`  
**Interactive Swagger UI**: `http://localhost:4000/api/docs`  
**OpenAPI JSON**: `http://localhost:4000/api/docs.json`  
**Postman Collection**: `postman/TripSphere.postman_collection.json`

## Authentication & Headers
- `Authorization: Bearer <accessToken>` (or `ts_access_token` HTTP-only cookie)
- `Idempotency-Key: <unique-key>` (recommended on `POST /holds`, `POST /reservations`, `POST /payments/intents`, `POST /refunds`)
- `X-Request-Id: <uuid>` (automatically echoed or generated)
- `X-Webhook-Signature: sha256=<hmac>` (required on `POST /webhooks/payments`)

## Standardized Response Envelopes
Success:
```json
{
  "success": true,
  "data": {},
  "meta": { "pagination": { "page": 1, "limit": 20, "total": 4, "totalPages": 1 } },
  "requestId": "uuid"
}
```
Error:
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_INVENTORY",
    "message": "Insufficient inventory on 2026-12-10: requested 2, available 1",
    "details": {},
    "requestId": "uuid"
  }
}
```

## Endpoint Groups
### Auth (`/auth`)
- `POST /auth/register` — Register traveler (`201`)
- `POST /auth/login` — Authenticate and receive JWT + refresh token (`200`)
- `POST /auth/refresh` — Rotate refresh token with reuse detection (`200`)
- `POST /auth/logout` — Revoke refresh token family & session (`200`)
- `GET /auth/me` — Get current user profile (`200`)

### Destinations & Properties (`/destinations`, `/properties`)
- `GET /destinations` — List destinations (`?q=&featured=true`)
- `GET /destinations/:id` — Destination detail + FastAPI analytics
- `GET /properties` — Search/filter properties (`destination`, `minPrice`, `maxPrice`, `minRating`, `amenity`, `propertyType`, `guests`, `sortBy`)
- `GET /properties/:id` — Property details, rooms, rate plans, cancellation policies
- `POST /properties`, `PATCH /properties/:id`, `DELETE /properties/:id` — Property Manager / Admin

### Rooms, Inventory, Rate Plans & Availability
- `GET /properties/:id/rooms`, `POST /rooms`, `PATCH /rooms/:id`
- `GET /inventory`, `PATCH /inventory` — Daily unit/override/closure management
- `GET /rate-plans`, `POST /rate-plans`, `PATCH /rate-plans/:id`, `POST /rate-plans/:id/seasonal-rates`
- `GET /availability?propertyId=&checkInDate=&checkOutDate=&roomsCount=&guestsCount=` — Real-time availability + FastAPI dynamic pricing quote

### Holds, Reservations, Payments, Cancellations & Refunds
- `POST /holds`, `GET /holds/:id`, `DELETE /holds/:id`
- `POST /reservations`, `GET /reservations`, `GET /reservations/:id`, `POST /reservations/:id/confirm`, `POST /reservations/:id/cancel`
- `POST /payments/intents`, `POST /payments/:id/verify`, `POST /webhooks/payments`
- `GET /refunds`, `POST /refunds`, `GET /refunds/:id`, `POST /refunds/:id/retry`

### Itineraries, Notifications, Analytics & Admin
- `GET /itineraries`, `POST /itineraries`, `GET /itineraries/:id`
- `GET /notifications`, `PATCH /notifications/:id/read`
- `GET /analytics/overview`, `GET /analytics/recommendations`
- `GET /audit-logs`
- `GET /admin/users`, `PATCH /admin/users/:id/role`, `GET /admin/roles`, `GET /admin/audit-logs`, `GET /admin/payments`, `GET /admin/configs`, `PUT /admin/configs`, `GET /admin/job-failures`, `GET /admin/system-health`
