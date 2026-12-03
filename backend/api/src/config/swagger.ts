import swaggerJsdoc from 'swagger-jsdoc';
import { env } from './env';

const bearerAuth = [{ bearerAuth: [] }];

const paths: Record<string, unknown> = {
  '/auth/register': {
    post: {
      tags: ['Auth'],
      summary: 'Register a new traveler account',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password', 'firstName', 'lastName'] } } } },
      responses: { '201': { description: 'User registered with access and refresh tokens' }, '409': { description: 'Email already exists' } },
    },
  },
  '/auth/login': {
    post: {
      tags: ['Auth'],
      summary: 'Authenticate and receive JWT + refresh token',
      responses: { '200': { description: 'Authenticated' }, '401': { description: 'Invalid credentials' } },
    },
  },
  '/auth/refresh': {
    post: {
      tags: ['Auth'],
      summary: 'Rotate refresh token with reuse family revocation',
      responses: { '200': { description: 'Rotated tokens' }, '401': { description: 'Expired or reused token' } },
    },
  },
  '/auth/logout': {
    post: { tags: ['Auth'], summary: 'Revoke active session and refresh token family', responses: { '200': { description: 'Logged out' } } },
  },
  '/auth/forgot-password': {
    post: { tags: ['Auth'], summary: 'Request single-use password reset token', responses: { '200': { description: 'Accepted' } } },
  },
  '/auth/reset-password': {
    post: { tags: ['Auth'], summary: 'Reset password using single-use token and revoke sessions', responses: { '200': { description: 'Password reset' }, '401': { description: 'Invalid or expired token' } } },
  },
  '/destinations': {
    get: { tags: ['Destinations'], summary: 'List and search destinations', responses: { '200': { description: 'Destination list' } } },
  },
  '/destinations/{id}': {
    get: { tags: ['Destinations'], summary: 'Get destination details and analytics', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Destination detail' } } },
  },
  '/properties': {
    get: { tags: ['Properties'], summary: 'Search and filter properties with FastAPI ranking', responses: { '200': { description: 'Paginated properties' } } },
    post: { tags: ['Properties'], summary: 'Create property (Property Manager / Admin)', security: bearerAuth, responses: { '201': { description: 'Property created' } } },
  },
  '/properties/{id}': {
    get: { tags: ['Properties'], summary: 'Get property details, rooms, rate plans, policies', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Property details' } } },
    patch: { tags: ['Properties'], summary: 'Update assigned property', security: bearerAuth, responses: { '200': { description: 'Updated' } } },
    delete: { tags: ['Properties'], summary: 'Deactivate assigned property', security: bearerAuth, responses: { '200': { description: 'Archived' } } },
  },
  '/properties/{id}/rooms': {
    get: { tags: ['Rooms'], summary: 'List active room types for property', responses: { '200': { description: 'Rooms list' } } },
  },
  '/rooms': {
    post: { tags: ['Rooms'], summary: 'Create room type and seed 60-day inventory', security: bearerAuth, responses: { '201': { description: 'Created' } } },
  },
  '/rooms/{id}': {
    patch: { tags: ['Rooms'], summary: 'Update room type', security: bearerAuth, responses: { '200': { description: 'Updated' } } },
  },
  '/inventory': {
    get: { tags: ['Inventory'], summary: 'Get daily inventory calendar for room type', security: bearerAuth, responses: { '200': { description: 'Daily inventory rows' } } },
    patch: { tags: ['Inventory'], summary: 'Update inventory capacity, blocks, price overrides, or closures', security: bearerAuth, responses: { '200': { description: 'Inventory updated' } } },
  },
  '/rate-plans': {
    get: { tags: ['RatePlans'], summary: 'List rate plans and seasonal rates', responses: { '200': { description: 'Rate plans' } } },
    post: { tags: ['RatePlans'], summary: 'Create rate plan', security: bearerAuth, responses: { '201': { description: 'Created' } } },
  },
  '/rate-plans/{id}': {
    patch: { tags: ['RatePlans'], summary: 'Update rate plan', security: bearerAuth, responses: { '200': { description: 'Updated' } } },
  },
  '/rate-plans/{id}/seasonal-rates': {
    post: { tags: ['RatePlans'], summary: 'Add seasonal rate rule', security: bearerAuth, responses: { '201': { description: 'Seasonal rate added' } } },
  },
  '/availability': {
    get: { tags: ['Availability'], summary: 'Check real-time room availability and dynamic FastAPI quote', responses: { '200': { description: 'Availability and pricing breakdown' } } },
  },
  '/holds': {
    post: { tags: ['Holds'], summary: 'Create concurrency-safe inventory hold (SELECT FOR UPDATE)', security: bearerAuth, responses: { '201': { description: 'Hold created' }, '409': { description: 'Insufficient inventory' } } },
  },
  '/holds/{id}': {
    get: { tags: ['Holds'], summary: 'Inspect inventory hold', security: bearerAuth, responses: { '200': { description: 'Hold details' } } },
    delete: { tags: ['Holds'], summary: 'Release active inventory hold', security: bearerAuth, responses: { '200': { description: 'Hold released' } } },
  },
  '/reservations': {
    post: { tags: ['Reservations'], summary: 'Create reservation from active hold', security: bearerAuth, responses: { '201': { description: 'Reservation created' } } },
    get: { tags: ['Reservations'], summary: 'List reservations (mine, managed, or all for support/admin)', security: bearerAuth, responses: { '200': { description: 'Reservation list' } } },
  },
  '/reservations/{id}': {
    get: { tags: ['Reservations'], summary: 'Get authorized reservation details and history', security: bearerAuth, responses: { '200': { description: 'Reservation detail' } } },
  },
  '/reservations/{id}/confirm': {
    post: { tags: ['Reservations'], summary: 'Confirm reservation (requires verified SUCCEEDED payment)', security: bearerAuth, responses: { '200': { description: 'Confirmed' }, '409': { description: 'Payment not verified' } } },
  },
  '/reservations/{id}/cancel': {
    post: { tags: ['Reservations'], summary: 'Cancel reservation, release inventory, and process policy refund', security: bearerAuth, responses: { '200': { description: 'Cancelled & refund processed' } } },
  },
  '/payments/intents': {
    post: { tags: ['Payments'], summary: 'Create sandbox payment intent', security: bearerAuth, responses: { '201': { description: 'Intent created' } } },
  },
  '/payments/{id}/verify': {
    post: { tags: ['Payments'], summary: 'Verify payment server-side and settle reservation', security: bearerAuth, responses: { '200': { description: 'Payment settled' } } },
  },
  '/webhooks/payments': {
    post: { tags: ['Payments'], summary: 'Ingest HMAC-signed payment webhook with idempotent deduplication', responses: { '200': { description: 'Webhook processed' }, '401': { description: 'Invalid signature' } } },
  },
  '/refunds': {
    get: { tags: ['Refunds'], summary: 'List refund records', security: bearerAuth, responses: { '200': { description: 'Refunds list' } } },
    post: { tags: ['Refunds'], summary: 'Create refund via cancellation policy', security: bearerAuth, responses: { '201': { description: 'Refund created' } } },
  },
  '/refunds/{id}': {
    get: { tags: ['Refunds'], summary: 'Get refund details', security: bearerAuth, responses: { '200': { description: 'Refund detail' } } },
  },
  '/refunds/{id}/retry': {
    post: { tags: ['Refunds'], summary: 'Retry failed refund (Support / Admin)', security: bearerAuth, responses: { '200': { description: 'Retried' } } },
  },
  '/itineraries': {
    get: { tags: ['Itineraries'], summary: 'List traveler itineraries', security: bearerAuth, responses: { '200': { description: 'Itineraries' } } },
    post: { tags: ['Itineraries'], summary: 'Create trip itinerary', security: bearerAuth, responses: { '201': { description: 'Created' } } },
  },
  '/itineraries/{id}': {
    get: { tags: ['Itineraries'], summary: 'Get itinerary details', security: bearerAuth, responses: { '200': { description: 'Itinerary detail' } } },
  },
  '/notifications': {
    get: { tags: ['Notifications'], summary: 'List user notifications', security: bearerAuth, responses: { '200': { description: 'Notifications' } } },
  },
  '/notifications/{id}/read': {
    patch: { tags: ['Notifications'], summary: 'Mark notification as read', security: bearerAuth, responses: { '200': { description: 'Marked read' } } },
  },
  '/analytics/overview': {
    get: { tags: ['Analytics'], summary: 'Property/Platform KPIs and revenue series', security: bearerAuth, responses: { '200': { description: 'Analytics overview' } } },
  },
  '/analytics/recommendations': {
    get: { tags: ['Analytics'], summary: 'Property recommendations scored by FastAPI', responses: { '200': { description: 'Recommendations' } } },
  },
  '/admin/users': {
    get: { tags: ['Admin'], summary: 'List all users and roles', security: bearerAuth, responses: { '200': { description: 'Users list' } } },
  },
  '/admin/users/{id}/role': {
    patch: { tags: ['Admin'], summary: 'Assign role or status to user', security: bearerAuth, responses: { '200': { description: 'Role updated' } } },
  },
  '/admin/audit-logs': {
    get: { tags: ['Admin'], summary: 'Inspect immutable audit logs', security: bearerAuth, responses: { '200': { description: 'Audit logs' } } },
  },
  '/admin/configs': {
    get: { tags: ['Admin'], summary: 'List system configurations', security: bearerAuth, responses: { '200': { description: 'Configs' } } },
    put: { tags: ['Admin'], summary: 'Upsert system configuration', security: bearerAuth, responses: { '200': { description: 'Saved' } } },
  },
  '/admin/system-health': {
    get: { tags: ['Admin'], summary: 'Check Postgres, Redis, FastAPI, and integration adapters', security: bearerAuth, responses: { '200': { description: 'System health' } } },
  },
};

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'TripSphere Core Business API',
      version: '1.0.0',
      description:
        'Authoritative REST API for TripSphere travel search, hotel inventory, holds, reservations, sandbox payments, cancellations, refunds, itineraries, and operations.',
    },
    servers: [
      {
        url: `http://localhost:${env.API_PORT}${env.API_PREFIX}`,
        description: 'Local Development Server',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    paths,
    tags: [
      { name: 'Health', description: 'Service health and readiness probes' },
      { name: 'Auth', description: 'Registration, login, refresh token rotation, password reset, logout' },
      { name: 'Destinations', description: 'Travel destination discovery' },
      { name: 'Properties', description: 'Property catalog and management' },
      { name: 'Rooms', description: 'Room types and amenities' },
      { name: 'Inventory', description: 'Daily room inventory calendar' },
      { name: 'RatePlans', description: 'Rate plans and seasonal pricing' },
      { name: 'Availability', description: 'Real-time availability & pricing quote' },
      { name: 'Holds', description: 'Temporary concurrency-safe inventory holds' },
      { name: 'Reservations', description: 'Reservation lifecycle and state transitions' },
      { name: 'Payments', description: 'Sandbox payment intents, verification, webhooks' },
      { name: 'Refunds', description: 'Cancellation refunds and status tracking' },
      { name: 'Itineraries', description: 'Traveler trip itineraries' },
      { name: 'Notifications', description: 'In-app and email notifications' },
      { name: 'Analytics', description: 'Property & platform analytics' },
      { name: 'Admin', description: 'Users, roles, audit logs, system config, job failures' },
    ],
  },
  apis: ['./src/modules/**/*.routes.ts', './src/app.ts'],
};

export const swaggerSpec = swaggerJsdoc(options);
