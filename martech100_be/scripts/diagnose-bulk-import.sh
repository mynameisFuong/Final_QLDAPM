#!/usr/bin/env bash
set -uo pipefail

CONTAINER="${CONTAINER:-martech100_backend}"
API="${API:-http://127.0.0.1:4000/api/v1}"
NGINX_CONTAINER="${NGINX_CONTAINER:-}"
FILE="${FILE:-}"
TOKEN="${TOKEN:-}"
ACCOUNT_ID="${ACCOUNT_ID:-}"

failures=0
ok() { printf '  PASS  %s\n' "$*"; }
bad() { printf '  FAIL  %s\n' "$*"; failures=$((failures + 1)); }
section() { printf '\n== %s\n' "$*"; }

usage() {
  cat <<'USAGE'
Read-only diagnosis of the Zalo bulk import on a deployed backend.

  CONTAINER=martech100_backend API=http://127.0.0.1:4000/api/v1 ./scripts/diagnose-bulk-import.sh

Optional smoke import (creates one DRAFT campaign, never starts sending):

  TOKEN=<admin jwt> ACCOUNT_ID=<zalo account uuid> FILE=./Test.xlsx ./scripts/diagnose-bulk-import.sh

Optional Nginx inspection: NGINX_CONTAINER=<name> (or run on the host with nginx installed).
USAGE
}

[ "${1:-}" = "--help" ] && { usage; exit 0; }

section "Container and build"
if docker inspect "$CONTAINER" >/dev/null 2>&1; then
  docker inspect "$CONTAINER" --format '  image={{.Image}} created={{.Created}} status={{.State.Status}} restarts={{.RestartCount}} oom={{.State.OOMKilled}}'
  [ "$(docker inspect "$CONTAINER" --format '{{.State.Status}}')" = running ] && ok "container is running" || bad "container is not running"
  [ "$(docker inspect "$CONTAINER" --format '{{.RestartCount}}')" -gt 3 ] && bad "container is restart-looping; check docker logs $CONTAINER"
else
  bad "container $CONTAINER not found"
fi

section "Environment inside the container"
worker=$(docker exec "$CONTAINER" printenv ZALO_BULK_WORKER_ENABLED 2>/dev/null || true)
migrations=$(docker exec "$CONTAINER" printenv RUN_MIGRATIONS 2>/dev/null || true)
echo "  ZALO_BULK_WORKER_ENABLED=${worker:-<unset>} RUN_MIGRATIONS=${migrations:-<unset>}"
[ "$worker" = "false" ] && bad "worker is switched off: the Send button stays disabled" || ok "worker is not switched off"

section "Prisma migrations"
status=$(docker exec "$CONTAINER" npx prisma migrate status 2>&1 | grep -v "npm notice" || true)
echo "$status" | grep -E "up to date|pending|not yet been applied|migrations found|^[0-9]{14}_" | head -n 8 | sed 's/^/  /'
if echo "$status" | grep -q "Database schema is up to date"; then
  ok "database schema is up to date"
else
  bad "pending migrations: run docker exec $CONTAINER npx prisma migrate deploy"
fi

section "Backend health and bulk endpoints"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$API/health/ready")
[ "$code" = "200" ] && ok "health/ready = 200" || bad "health/ready = $code"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$API/zalo-personal/bulk-campaigns")
[ "$code" = "401" ] && ok "bulk endpoint reachable (401 without token)" || bad "bulk endpoint answered $code without a token"

section "Reverse proxy limits"
if [ -n "$NGINX_CONTAINER" ]; then
  nginx_dump=$(docker exec "$NGINX_CONTAINER" nginx -T 2>/dev/null || true)
elif command -v nginx >/dev/null 2>&1; then
  nginx_dump=$(nginx -T 2>/dev/null || true)
else
  nginx_dump=""
fi
if [ -z "$nginx_dump" ]; then
  echo "  nginx not inspected (set NGINX_CONTAINER or run on the host)"
else
  echo "$nginx_dump" | grep -E "client_max_body_size|proxy_read_timeout|proxy_send_timeout|proxy_buffering" | sort -u | sed 's/^/  /'
  echo "$nginx_dump" | grep -Eq "client_max_body_size +([6-9]|[1-9][0-9]+)m" && ok "client_max_body_size allows a 5 MB workbook" || bad "client_max_body_size is below 6m: workbooks over 1 MB are rejected with 413"
fi

if [ -n "$TOKEN" ] && [ -n "$ACCOUNT_ID" ] && [ -f "$FILE" ]; then
  section "Smoke import (DRAFT only, nothing is sent)"
  request_id=$(cat /proc/sys/kernel/random/uuid 2>/dev/null || uuidgen 2>/dev/null || node -pe "require('crypto').randomUUID()")
  body=$(mktemp)
  curl -s --max-time 130 -o "$body" -w '  http=%{http_code} total=%{time_total}s\n' -X POST "$API/zalo-personal/bulk-campaigns/import" \
    -H "Authorization: Bearer $TOKEN" -F "requestId=$request_id" -F "accountId=$ACCOUNT_ID" \
    -F "name=diagnose $(date +%H%M%S)" -F "intervalMs=10000" -F "file=@$FILE"
  campaign=$(sed -n 's/.*"campaign":{"id":"\([^"]*\)".*/\1/p' "$body")
  if [ -n "$campaign" ]; then
    ok "campaign $campaign created"
    detail=$(curl -s --max-time 15 -w '\n  http=%{http_code} total=%{time_total}s' "$API/zalo-personal/bulk-campaigns/$campaign" -H "Authorization: Bearer $TOKEN")
    echo "$detail" | grep -o '"status":"[A-Z]*"\|"workerEnabled":[a-z]*\|"totalMessages":[0-9]*' | sort -u | sed 's/^/  /'
    echo "$detail" | tail -n 1
    echo "$detail" | grep -q '"workerEnabled":true' && ok "workerEnabled=true: Send can be enabled" || bad "workerEnabled=false: Send stays disabled"
  else
    bad "import failed: $(head -c 300 "$body")"
  fi
  rm -f "$body"
fi

printf '\n%s check(s) failed\n' "$failures"
[ "$failures" -eq 0 ]
