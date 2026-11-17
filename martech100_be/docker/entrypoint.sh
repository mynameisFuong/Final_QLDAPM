#!/bin/sh
set -e

# The shared .env points DATABASE_URL at the host's loopback (127.0.0.1:3308),
# which inside this container is the container itself. Rewrite a loopback host
# to DATABASE_HOST_OVERRIDE (docker-compose sets host.docker.internal) so the
# same .env works both for a local `node dist/main` and for the container.
if [ -n "$DATABASE_HOST_OVERRIDE" ]; then
  DATABASE_URL=$(printf '%s' "$DATABASE_URL" | sed -E "s#@(127\.0\.0\.1|localhost)(:|/)#@${DATABASE_HOST_OVERRIDE}\2#")
  export DATABASE_URL
fi

# Migrations are opt-in: a container restart must never change the schema on
# its own. Run them deliberately with RUN_MIGRATIONS=true.
if [ "$RUN_MIGRATIONS" = "true" ]; then
  echo "Applying database migrations..."
  npx prisma migrate deploy
else
  echo "Skipping database migrations (set RUN_MIGRATIONS=true to apply them)."
fi

echo "Starting application..."
exec node dist/main
