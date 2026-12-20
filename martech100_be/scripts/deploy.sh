#!/usr/bin/env bash
#
# Deploy martech100_be via PM2 on a server that already has Node.js and PM2,
# and network access to the MySQL server configured in .env.
#
# Deploys the working tree as-is — does not touch git.
#
# Usage:
#   ./scripts/deploy.sh              # install, migrate, build, (re)start
#   ./scripts/deploy.sh --no-migrate # skip `prisma migrate deploy`
#
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

APP_NAME="martech100-be"
DO_MIGRATE=1

for arg in "$@"; do
  case "$arg" in
    --no-migrate) DO_MIGRATE=0 ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

log() { echo -e "\n\033[1;36m==> $*\033[0m"; }

if [ ! -f .env ]; then
  echo "Missing .env — copy .env.example to .env and fill it in first." >&2
  exit 1
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo "pm2 not found. Install it first: npm install -g pm2" >&2
  exit 1
fi

log "Installing dependencies"
npm ci

log "Generating Prisma client"
npx prisma generate

if [ "$DO_MIGRATE" -eq 1 ]; then
  log "Checking migrations for missing ENGINE=InnoDB"
  node scripts/check-innodb-engine.js

  log "Applying database migrations"
  npx prisma migrate deploy
fi

log "Building"
npm run build

log "Starting/restarting via PM2"
if pm2 describe "$APP_NAME" >/dev/null 2>&1; then
  pm2 restart ecosystem.config.js --update-env
else
  pm2 start ecosystem.config.js
fi

pm2 save

log "Deploy finished"
pm2 status "$APP_NAME"
