# TripSphere Deployment Guide (`DEPLOYMENT.md`)

## 1. Environments
- **Local Development**: Node.js, Python venv, local PostgreSQL 16+, Redis 7 (or Docker Compose).
- **Staging**: Docker Compose / container orchestrator behind Nginx TLS termination with staging secrets.
- **Production**: Private VPC subnet for PostgreSQL and Redis (no public port bindings), HTTPS via Nginx (`infrastructure/nginx/nginx.prod.ssl.conf`), automated daily `pg_dump` backups (`infrastructure/scripts/backup-postgres.sh`), and health checks across all services.

## 2. Docker Compose Stack
1. Copy `.env.example` to `.env` and replace all `replace_with_*` placeholders with strong secrets.
2. Start the entire stack:
   ```bash
   docker compose up -d --build
   ```
3. Seed initial synthetic demonstration records (one-time):
   ```bash
   docker compose exec express-api npx prisma db seed
   ```
4. Access points:
   - Frontend / Nginx Gateway: `http://localhost` (or `http://localhost:3000`)
   - Core API: `http://localhost:4000/api/v1`
   - Swagger UI: `http://localhost:4000/api/docs`
   - FastAPI Service: `http://localhost:8000/health`

## 3. Production Hardening Checklist
- Set `NODE_ENV=production`, `COOKIE_SECURE=true`, and strong 64-byte secrets for `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `PYTHON_SERVICE_TOKEN`, and `PAYMENT_WEBHOOK_SECRET`.
- Remove public `ports:` on `postgres` and `redis` (already internal-only in `docker-compose.yml`).
- Mount TLS certificates into Nginx and enable `infrastructure/nginx/nginx.prod.ssl.conf`.
- Schedule `infrastructure/scripts/backup-postgres.sh` via cron/systemd for encrypted off-host PostgreSQL backups.
