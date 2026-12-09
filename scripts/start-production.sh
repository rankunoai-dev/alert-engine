#!/bin/sh
# Production start: picks safe defaults on Railway, applies database
# migrations, then starts Next.js. Migrations run here, not in a build or
# pre-deploy step, because Railway mounts volumes only when the app starts.
set -e

# On Railway with a volume attached, default the SQLite file onto the volume.
if [ -z "$DATABASE_URL" ] && [ -n "$RAILWAY_VOLUME_MOUNT_PATH" ]; then
  export DATABASE_URL="file:${RAILWAY_VOLUME_MOUNT_PATH}/prod.db"
fi

# Refuse to start on Railway with SQLite but no volume: the database would be
# silently wiped on every redeploy. Set ALLOW_EPHEMERAL_DB=true to override.
case "$DATABASE_URL" in
  file:*)
    if [ -n "$RAILWAY_ENVIRONMENT" ] && [ -z "$RAILWAY_VOLUME_MOUNT_PATH" ] && [ "$ALLOW_EPHEMERAL_DB" != "true" ]; then
      echo "FATAL: SQLite database but no Railway volume is attached. Attach a volume (e.g. mounted at /data) and redeploy." >&2
      exit 1
    fi
    ;;
  "")
    echo "FATAL: DATABASE_URL is not set." >&2
    exit 1
    ;;
esac

# Email links default to the Railway public domain.
if [ -z "$APP_BASE_URL" ] && [ -n "$RAILWAY_PUBLIC_DOMAIN" ]; then
  export APP_BASE_URL="https://${RAILWAY_PUBLIC_DOMAIN}"
fi

npx prisma migrate deploy
exec npx next start -H 0.0.0.0 -p "${PORT:-3000}"
