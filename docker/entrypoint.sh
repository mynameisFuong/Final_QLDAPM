#!/bin/sh
set -e

if [ -n "$DATABASE_HOST_OVERRIDE" ]; then
  DATABASE_URL=$(printf '%s' "$DATABASE_URL" | sed -E "s#@(127\.0\.0\.1|localhost)(:|/)#@${DATABASE_HOST_OVERRIDE}\2#")
  export DATABASE_URL
fi

if [ "$INIT_DEMO" = "true" ]; then
  (cd /app/martech100_be && node scripts/init-demo.cjs)
  unset DEMO_PASSWORD
elif [ "$RUN_MIGRATIONS" = "true" ]; then
  echo "Applying database migrations..."
  if [ "${MIGRATION_DIALECT:-}" = "mysql8" ]; then
    (cd /app/martech100_be && node scripts/deploy-mysql8.cjs)
  else
    (cd /app/martech100_be && npx prisma migrate deploy)
  fi
else
  echo "Skipping database migrations (set RUN_MIGRATIONS=true to apply them)."
fi

echo "Starting unified Martech100 single-process application..."
cd /app
exec node server.js
