#!/usr/bin/env bash
# Ubuntu 24.04, fresh Altare Sandbox, run as root in the project directory.
set -euo pipefail
cd "$(dirname "$0")"
state=/root/.qldapm
node=node-v22.22.2-linux-x64
export PATH="$state/$node/bin:/usr/sbin:$PATH"
action=${1:-help}
case "$action" in
  install)
    origin=${2:-}
    port=${3:-}
    [[ "$origin" =~ ^https://[A-Za-z0-9.-]+$ || ( "$origin" == http://localhost:3030 && "$port" == 3030 ) ]] &&
      [[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] &&
      (( port <= 65535 && port != 25531 && port != 3306 )) ||
      { echo 'Usage: bash altare.sh install https://your-host PORT or bash altare.sh install http://localhost:3030 3030'; exit 1; }
    install -d -m 700 "$state"
    if [[ -e .env.demo || -e "$state/port" ]]; then
      echo 'Existing configuration. Use build or start.'; exit 1
    fi
    apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl openssl xz-utils build-essential python3 mysql-server-core-8.0 mysql-client-core-8.0
    (
      cd "$state"
      url=https://nodejs.org/dist/v22.22.2
      curl -fsSLO "$url/$node.tar.xz"
      curl -fsSL "$url/SHASUMS256.txt" | grep "  $node.tar.xz$" | sha256sum -c -
      # GNU tar can fail on nested directories in Altare Sandbox.
      python3 -m tarfile -e "$node.tar.xz" . --filter data
      node -v
      npm -v
    )
    id mysql >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin mysql
    sh docker/demo-env.sh "$origin"
    echo "$port" > "$state/port"
    action=build ;;
  build|start|test) ;;
  *) echo 'Use install HTTPS_URL PORT, build, start or test'; exit 1 ;;
esac
port=$(cat "$state/port")
if [[ "$action" == build ]]; then
  if [[ "${INSTALL_TIKTOK_BROWSER:-true}" == true ]]; then
    if ! dpkg -s python3-venv >/dev/null 2>&1; then
      apt-get update
      DEBIAN_FRONTEND=noninteractive apt-get install -y python3-venv
    fi
    python3 -m venv "$state/tiktok"
    "$state/tiktok/bin/pip" install -r martech100_be/python/requirements-tiktok.txt
    "$state/tiktok/bin/python" -m playwright install --with-deps chromium
  fi
  (cd martech100_be && npm ci && npx prisma generate && npm run build)
  (cd martech100_fe && npm ci && ALTARE_BUILD=1 NEXT_PUBLIC_API_BASE_URL="" npm run build)
fi
# A generated demo secret must not override the registered Meta app.
runtime_fb_secret=${FB_APP_SECRET:-}
source .env.demo
if [[ -n "$runtime_fb_secret" ]]; then
  export FB_APP_SECRET="$runtime_fb_secret"
elif grep -qsE '^[[:space:]]*FB_APP_SECRET=' .env martech100_be/.env; then
  unset FB_APP_SECRET
else
  export FB_APP_SECRET
fi
if [[ -z "${FB_APP_ID:-}" ]] && ! grep -qsE '^[[:space:]]*FB_APP_ID=' .env martech100_be/.env; then
  export FB_APP_ID=disabled
fi
for key in FB_APP_ID FB_WEBHOOK_VERIFY_TOKEN ZALO_APP_ID ZALO_APP_SECRET ZALO_REDIRECT_URI ZALO_OAUTH_RESULT_REDIRECT_URI; do
  if [[ -n "${!key:-}" ]]; then export "$key"; fi
done
export NODE_ENV=production PORT="$port" HOSTNAME=0.0.0.0
if [[ "$PUBLIC_ORIGIN" == http://localhost:3030 ]]; then
  export HOSTNAME=127.0.0.1
fi
export JWT_SECRET ADMIN_COOKIE_SECRET TOKEN_ENCRYPTION_KEY OTP_SECRET
export DATABASE_URL="mysql://demo:$MYSQL_PASSWORD@127.0.0.1:3306/qldapm_demo"
export CORS_ALLOWED_ORIGINS="$PUBLIC_ORIGIN"
export FB_REDIRECT_URI="$PUBLIC_ORIGIN/api/v1/facebook/oauth/callback"
export FB_OAUTH_RESULT_REDIRECT_URI="$PUBLIC_ORIGIN/settings/facebook"
if [[ -x "$state/tiktok/bin/python" && "${INSTALL_TIKTOK_BROWSER:-true}" == true ]]; then
  export TIKTOK_PUBLIC_COMMENTS_PYTHON="$state/tiktok/bin/python"
  export TIKTOK_PUBLIC_COMMENTS_ENABLED=true TIKTOK_PUBLIC_CHANNELS_ENABLED=true
else
  export TIKTOK_PUBLIC_COMMENTS_ENABLED=false TIKTOK_PUBLIC_CHANNELS_ENABLED=false
fi
if [[ "$action" != test ]]; then
  db=/var/lib/qldapm-mysql
  socket=$db/mysql.sock
  install -d -m 700 -o mysql -g mysql "$db"
  sql=(mysql --no-defaults --socket="$socket" -uroot)
  if [[ ! -d "$db/mysql" ]]; then
    mysqld --no-defaults --user=mysql --secure-file-priv=NULL --datadir="$db" --initialize-insecure
  fi
  if ! MYSQL_PWD="$MYSQL_ROOT_PASSWORD" "${sql[@]}" -e 'SELECT 1' >/dev/null 2>&1; then
    args=(--no-defaults --user=mysql --secure-file-priv=NULL --datadir="$db" --socket="$socket" --pid-file="$db/mysql.pid" --mysqlx=OFF --log-error="$db/mysql.log" --daemonize)
    if [[ ! -f "$state/configured" ]]; then
      mysqld "${args[@]}" --skip-networking
      "${sql[@]}" <<SQL
ALTER USER 'root'@'localhost' IDENTIFIED BY '$MYSQL_ROOT_PASSWORD';
CREATE DATABASE qldapm_demo;
CREATE USER 'demo'@'127.0.0.1' IDENTIFIED BY '$MYSQL_PASSWORD';
GRANT ALL ON qldapm_demo.* TO 'demo'@'127.0.0.1';
SHUTDOWN;
SQL
      touch "$state/configured"
      for i in {1..60}; do [[ -e "$db/mysql.pid" ]] || break; sleep 1; done
    fi
    mysqld "${args[@]}" --bind-address=127.0.0.1 --skip-name-resolve
  fi
  if [[ -s "$state/app.pid" ]] && [[ "$(readlink "/proc/$(cat "$state/app.pid")/cwd" || true)" == "$PWD/martech100_be" ]]; then
    echo 'App already running'
  else
    # Altare can expose a different /proc cwd. Never replace the live PID/log
    # or accept an old server's readiness response after a bind failure.
    if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
      echo "Port $port is already in use. Stop the existing server before restarting." >&2
      exit 1
    fi
    (cd martech100_be && DEMO_PASSWORD="$DEMO_PASSWORD" node scripts/init-demo.cjs)
    nohup node server.js > "$state/app.log" 2>&1 < /dev/null &
    echo $! > "$state/app.pid"
  fi
  for i in {1..90}; do
    curl -fsS "http://127.0.0.1:$port/api/v1/health/ready" >/dev/null 2>&1 && break
    kill -0 "$(cat "$state/app.pid")" 2>/dev/null || { tail -40 "$state/app.log"; exit 1; }
    sleep 1
  done
fi
DEMO_PASSWORD="$DEMO_PASSWORD" node tests/smoke-demo.mjs
echo "$PUBLIC_ORIGIN/login"
