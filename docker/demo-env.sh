#!/bin/sh
set -eu
origin=${1:-http://localhost:3030}
case "$origin" in
  http://localhost:3030) ;;
  https://*) printf '%s\n' "$origin" | grep -Eq '^https://[a-zA-Z0-9.-]+(:[0-9]+)?$' || exit 1 ;;
  *) echo "Use https://your.domain without a trailing slash" >&2; exit 1 ;;
esac
umask 077
set -C
secret() { openssl rand -hex 32; }
{
  echo "PUBLIC_ORIGIN=$origin"
  for key in MYSQL_PASSWORD MYSQL_ROOT_PASSWORD JWT_SECRET ADMIN_COOKIE_SECRET TOKEN_ENCRYPTION_KEY OTP_SECRET FB_APP_SECRET DEMO_PASSWORD; do
    echo "$key=$(secret)"
  done
} > .env.demo
