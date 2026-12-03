#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/tripsphere}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

PGHOST="${POSTGRES_HOST:-localhost}"
PGPORT="${POSTGRES_PORT:-5432}"
PGUSER="${POSTGRES_USER:-tripsphere}"
PGDATABASE="${POSTGRES_DB:-tripsphere}"

pg_dump -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -Fc "$PGDATABASE" > "$BACKUP_DIR/tripsphere_${TIMESTAMP}.dump"
find "$BACKUP_DIR" -name "tripsphere_*.dump" -mtime +14 -delete
echo "Backup created: $BACKUP_DIR/tripsphere_${TIMESTAMP}.dump"
