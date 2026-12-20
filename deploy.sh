#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

APP_NAME="martech100"
LEGACY_APPS=("martech100-be" "martech100-fe")
DO_MIGRATE=1
SKIP_INSTALL=0
DELETE_LEGACY=0
HEALTH_TIMEOUT_SEC="${HEALTH_TIMEOUT_SEC:-60}"
TARGET_PORT="${PORT:-3030}"
export PORT="$TARGET_PORT"

for arg in "$@"; do
  case "$arg" in
    --no-migrate) DO_MIGRATE=0 ;;
    --skip-install) SKIP_INSTALL=1 ;;
    --delete-legacy) DELETE_LEGACY=1 ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

log() { echo -e "\n\033[1;36m==> $*\033[0m"; }
warn() { echo -e "\033[1;33m[warn] $*\033[0m" >&2; }

if ! command -v node >/dev/null 2>&1; then
  echo "Không tìm thấy Node.js. Cần Node >= 22." >&2
  exit 1
fi

NODE_MAJOR="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Cần Node >= 22, đang chạy $(node -v)." >&2
  exit 1
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo "Không tìm thấy pm2. Cài bằng: npm install -g pm2" >&2
  exit 1
fi

if ! command -v lsof >/dev/null 2>&1 && ! command -v ss >/dev/null 2>&1; then
  echo "Cần lsof hoặc ss để xác minh PID đang giữ cổng ${TARGET_PORT} trước khi chuyển đổi PM2." >&2
  exit 1
fi

if [ ! -f .env ] && [ ! -f martech100_be/.env ]; then
  echo "Thiếu file .env (ở thư mục gốc hoặc martech100_be/.env)." >&2
  exit 1
fi

if [ "$SKIP_INSTALL" -eq 0 ]; then
  log "Cài dependencies BE & FE"
  npm --prefix martech100_be ci
  npm --prefix martech100_fe ci
fi

log "Generate Prisma client"
npm --prefix martech100_be run prisma:generate

if [ "$DO_MIGRATE" -eq 1 ]; then
  log "Kiểm tra migrations & chạy prisma migrate deploy"
  (
    cd martech100_be
    if [ ! -f .env ] && [ -f "$ROOT_DIR/.env" ]; then
      set -a
      # shellcheck disable=SC1091
      source "$ROOT_DIR/.env"
      set +a
    fi
    node scripts/check-innodb-engine.js
    npx prisma migrate deploy
  )
fi

log "Build Backend"
npm --prefix martech100_be run build

log "Build Frontend (same-origin)"
NEXT_PUBLIC_API_BASE_URL="${NEXT_PUBLIC_API_BASE_URL:-}" npm --prefix martech100_fe run build

# Strictly executes `pm2 jlist` and verifies stdout parses as a JSON array.
fetch_pm2_jlist() {
  local raw rc=0
  if raw="$(pm2 jlist)"; then
    :
  else
    rc=$?
    warn "Lệnh 'pm2 jlist' thất bại (exit ${rc}) — không thể kiểm tra tiến trình hiện tại."
    return "$rc"
  fi
  if ! printf '%s' "$raw" | node -e "
    let s = '';
    process.stdin.on('data', (c) => (s += c));
    process.stdin.on('end', () => {
      try {
        const parsed = JSON.parse(s);
        if (!Array.isArray(parsed)) process.exit(1);
      } catch {
        process.exit(1);
      }
    });
  "; then
    warn "Dữ liệu từ 'pm2 jlist' không phải mảng JSON hợp lệ — dừng deploy để tránh xung đột tiến trình."
    return 1
  fi
  printf '%s' "$raw"
}

extract_legacy_apps_from_json() {
  local json_raw="$1"
  local mode="${2:-active}"
  printf '%s' "$json_raw" | node -e "
    let s = '';
    process.stdin.on('data', (c) => (s += c));
    process.stdin.on('end', () => {
      const list = JSON.parse(s);
      const targets = new Set(['martech100-be', 'martech100-fe']);
      for (const proc of list) {
        if (!targets.has(proc?.name)) continue;
        const status = proc?.pm2_env?.status;
        if ('${mode}' === 'all' || status !== 'stopped') {
          console.log(proc.name);
        }
      }
    });
  "
}

extract_pm2_info_from_json() {
  local json_raw="$1"
  local target_name="$2"
  local field="$3"
  printf '%s' "$json_raw" | node -e "
    let s = '';
    process.stdin.on('data', (c) => (s += c));
    process.stdin.on('end', () => {
      const list = JSON.parse(s);
      const proc = list.find((p) => p?.name === '${target_name}');
      if (!proc) process.exit(0);
      if ('${field}' === 'exists') console.log('1');
      if ('${field}' === 'status') console.log(proc?.pm2_env?.status ?? '');
      if ('${field}' === 'pid') console.log(proc?.pid ?? 0);
    });
  "
}

get_pm2_info_for() {
  local target_name="$1"
  local field="$2"
  local raw
  raw="$(pm2 jlist 2>/dev/null)" || return 0
  printf '%s' "$raw" | node -e "
    let s = '';
    process.stdin.on('data', (c) => (s += c));
    process.stdin.on('end', () => {
      let list;
      try { list = JSON.parse(s); } catch { process.exit(0); }
      if (!Array.isArray(list)) process.exit(0);
      const proc = list.find((p) => p?.name === '${target_name}');
      if (!proc) process.exit(0);
      if ('${field}' === 'status') console.log(proc?.pm2_env?.status ?? '');
      if ('${field}' === 'pid') console.log(proc?.pid ?? 0);
    });
  "
}

is_port_listening() {
  node -e "
    const net = require('node:net');
    const socket = net.connect({ host: '127.0.0.1', port: Number('${TARGET_PORT}') });
    socket.setTimeout(500);
    socket.on('connect', () => { socket.destroy(); process.exit(0); });
    socket.on('timeout', () => { socket.destroy(); process.exit(1); });
    socket.on('error', () => { process.exit(1); });
  " >/dev/null 2>&1
}

get_port_listener_pids() {
  local pids=""
  if command -v lsof >/dev/null 2>&1; then
    pids="$(lsof -nP -iTCP:"$TARGET_PORT" -sTCP:LISTEN -t 2>/dev/null || true)"
  fi
  if [ -z "$pids" ] && command -v ss >/dev/null 2>&1; then
    pids="$(ss -ltnp "sport = :$TARGET_PORT" 2>/dev/null | grep -oE 'pid=[0-9]+' | cut -d= -f2 || true)"
  fi
  printf '%s\n' "$pids" | awk 'NF && !seen[$0]++'
}

check_health_ready() {
  node -e "
    fetch('http://127.0.0.1:' + Number('${TARGET_PORT}') + '/api/v1/health/ready', {
      signal: AbortSignal.timeout(3000),
    })
      .then((res) => process.exit(res.status === 200 ? 0 : 1))
      .catch(() => process.exit(1));
  " >/dev/null 2>&1
}

is_app_healthy_with_pid() {
  local expected_pid="${1:-}"
  local st cur_pid listener_pids
  st="$(get_pm2_info_for "$APP_NAME" status)"
  cur_pid="$(get_pm2_info_for "$APP_NAME" pid)"
  [ "$st" = "online" ] || return 1
  [ -n "$cur_pid" ] && [ "$cur_pid" -gt 0 ] 2>/dev/null || return 1
  if [ -n "$expected_pid" ] && [ "$cur_pid" != "$expected_pid" ]; then
    return 1
  fi
  listener_pids="$(get_port_listener_pids)"
  [ -n "$listener_pids" ] || return 1
  printf '%s\n' "$listener_pids" | grep -qx "$cur_pid" || return 1
  check_health_ready || return 1
  printf '%s\n' "$cur_pid"
}

# Validate PM2 state upfront in the main shell before mutating any process.
INITIAL_PM2_JSON="$(fetch_pm2_jlist)"

ACTIVE_LEGACY_APPS=()
while IFS= read -r legacy_name; do
  [ -n "$legacy_name" ] && ACTIVE_LEGACY_APPS+=("$legacy_name")
done < <(extract_legacy_apps_from_json "$INITIAL_PM2_JSON" active)

APP_ALREADY_EXISTS="$(extract_pm2_info_from_json "$INITIAL_PM2_JSON" "$APP_NAME" exists)"
APP_ALREADY_EXISTS="${APP_ALREADY_EXISTS:-0}"
PREV_APP_STATUS="$(extract_pm2_info_from_json "$INITIAL_PM2_JSON" "$APP_NAME" status)"
PREV_APP_PID="$(extract_pm2_info_from_json "$INITIAL_PM2_JSON" "$APP_NAME" pid)"
PREV_APP_PID="${PREV_APP_PID:-0}"

CUTOVER_ACTIVE=0
ROLLBACK_DONE=0
FRESH_START_ATTEMPTED=0
RESTART_ATTEMPTED=0
ACTUALLY_STOPPED_LEGACY_APPS=()

rollback_cutover() {
  if [ "$ROLLBACK_DONE" -eq 1 ]; then
    return 0
  fi
  ROLLBACK_DONE=1

  if [ "$RESTART_ATTEMPTED" -eq 1 ] && [ "$PREV_APP_STATUS" = "online" ] && [ "$PREV_APP_PID" -gt 0 ] 2>/dev/null; then
    local kept_pid=""
    if kept_pid="$(is_app_healthy_with_pid "$PREV_APP_PID")" || kept_pid="$(is_app_healthy_with_pid "")"; then
      warn "Giữ nguyên ${APP_NAME} (PID ${kept_pid}) đang phục vụ tốt tại cổng ${TARGET_PORT} (không gọi pm2 stop và không bật lại app legacy để tránh chạy trùng backend)."
      return 0
    fi
  fi

  if [ "${#ACTUALLY_STOPPED_LEGACY_APPS[@]}" -gt 0 ]; then
    if [ "$FRESH_START_ATTEMPTED" -eq 1 ] || [ "$RESTART_ATTEMPTED" -eq 1 ]; then
      pm2 stop "$APP_NAME" >/dev/null 2>&1 || true
    fi

    warn "Đang rollback: bật lại app PM2 cũ (${ACTUALLY_STOPPED_LEGACY_APPS[*]})..."
    if ! pm2 start "${ACTUALLY_STOPPED_LEGACY_APPS[@]}"; then
      warn "Lệnh 'pm2 start ${ACTUALLY_STOPPED_LEGACY_APPS[*]}' trả lỗi khi rollback — cần kiểm tra PM2 ngay!"
    fi

    local deadline=$((SECONDS + 15))
    local all_recovered=0
    local unrecovered=()
    while [ "$SECONDS" -lt "$deadline" ]; do
      unrecovered=()
      for legacy_name in "${ACTUALLY_STOPPED_LEGACY_APPS[@]}"; do
        local st pid
        st="$(get_pm2_info_for "$legacy_name" status)"
        pid="$(get_pm2_info_for "$legacy_name" pid)"
        if [ "$st" != "online" ] || ! [ -n "$pid" ] || ! [ "$pid" -gt 0 ] 2>/dev/null; then
          unrecovered+=("$legacy_name(${st:-unknown})")
        fi
      done
      if [ "${#unrecovered[@]}" -eq 0 ]; then
        all_recovered=1
        break
      fi
      sleep 1
    done

    if [ "$all_recovered" -eq 1 ]; then
      warn "Rollback thành công: các app cũ (${ACTUALLY_STOPPED_LEGACY_APPS[*]}) đã online trở lại."
    else
      warn "Rollback CHƯA hoàn toàn: app chưa online lại gồm: ${unrecovered[*]}. Hãy kiểm tra 'pm2 status' ngay!"
    fi
    return 0
  fi

  if [ "$RESTART_ATTEMPTED" -eq 1 ] && [ "$PREV_APP_STATUS" = "online" ] && [ "$PREV_APP_PID" -gt 0 ] 2>/dev/null; then
    warn "${APP_NAME} không còn khỏe sau khi restart thất bại (PID cũ: ${PREV_APP_PID}). Không chạy pm2 save; hãy kiểm tra 'pm2 status' và 'pm2 logs ${APP_NAME}'."
    return 0
  fi

  if [ "$FRESH_START_ATTEMPTED" -eq 1 ]; then
    pm2 stop "$APP_NAME" >/dev/null 2>&1 || true
  fi
}

on_exit() {
  local exit_code=$?
  if [ "$exit_code" -ne 0 ] && [ "$CUTOVER_ACTIVE" -eq 1 ]; then
    warn "Deploy gặp lỗi (exit ${exit_code}) trong quá trình chuyển đổi — kích hoạt rollback tự động..."
    rollback_cutover
  fi
}
trap on_exit EXIT

if [ "$PREV_APP_STATUS" != "online" ] && [ "${#ACTIVE_LEGACY_APPS[@]}" -eq 0 ] && is_port_listening; then
  echo "Cổng ${TARGET_PORT} đang có tiến trình khác lắng nghe (PIDs: $(get_port_listener_pids | tr '\n' ' ')). Hãy giải phóng cổng trước khi start $APP_NAME." >&2
  exit 1
fi

CUTOVER_ACTIVE=1

if [ "${#ACTIVE_LEGACY_APPS[@]}" -gt 0 ]; then
  log "Dừng app PM2 cũ trước khi chuyển sang 1 process: ${ACTIVE_LEGACY_APPS[*]}"
  for legacy_name in "${ACTIVE_LEGACY_APPS[@]}"; do
    if pm2 stop "$legacy_name"; then
      ACTUALLY_STOPPED_LEGACY_APPS+=("$legacy_name")
    else
      rc=$?
      warn "Không thể dừng app PM2 cũ '${legacy_name}' (exit ${rc})."
      exit "$rc"
    fi
  done

  # Wait up to 15s for the legacy FE/BE processes to release TARGET_PORT
  if [ "$PREV_APP_STATUS" != "online" ]; then
    port_freed=0
    for _ in $(seq 1 15); do
      if ! is_port_listening; then
        port_freed=1
        break
      fi
      sleep 1
    done
    if [ "$port_freed" -ne 1 ]; then
      warn "Cổng ${TARGET_PORT} vẫn bị chiếm sau khi dừng ${ACTUALLY_STOPPED_LEGACY_APPS[*]}."
      exit 1
    fi
  fi
fi

log "Khởi động / restart PM2 (1 process: $APP_NAME trên cổng $TARGET_PORT)"
mkdir -p logs
if [ "$APP_ALREADY_EXISTS" -eq 1 ]; then
  RESTART_ATTEMPTED=1
  if pm2 restart ecosystem.config.js --update-env; then
    :
  else
    rc=$?
    warn "Lệnh 'pm2 restart ecosystem.config.js --update-env' thất bại (exit ${rc})."
    pm2 logs "$APP_NAME" --lines 40 --nostream || true
    exit "$rc"
  fi
else
  FRESH_START_ATTEMPTED=1
  if pm2 start ecosystem.config.js; then
    :
  else
    rc=$?
    warn "Lệnh 'pm2 start ecosystem.config.js' thất bại (exit ${rc})."
    pm2 logs "$APP_NAME" --lines 40 --nostream || true
    exit "$rc"
  fi
fi

log "Chờ $APP_NAME sẵn sàng (xác nhận PID giữ cổng $TARGET_PORT & GET /api/v1/health/ready == 200)"
ready=0
last_check_reason="hết thời gian chờ"
deadline=$((SECONDS + HEALTH_TIMEOUT_SEC))
while [ "$SECONDS" -lt "$deadline" ]; do
  pm2_status="$(get_pm2_info_for "$APP_NAME" status)"
  pm2_pid="$(get_pm2_info_for "$APP_NAME" pid)"

  if [ "$pm2_status" != "online" ] || [ -z "$pm2_pid" ] || ! [ "$pm2_pid" -gt 0 ] 2>/dev/null; then
    last_check_reason="PM2 '${APP_NAME}' chưa online (status='${pm2_status:-unknown}', pid='${pm2_pid:-0}')"
    sleep 2
    continue
  fi

  if [ "$RESTART_ATTEMPTED" -eq 1 ] && [ "$PREV_APP_STATUS" = "online" ] && [ "$PREV_APP_PID" -gt 0 ] 2>/dev/null && [ "$pm2_pid" = "$PREV_APP_PID" ]; then
    last_check_reason="PM2 '${APP_NAME}' vẫn đang chạy PID cũ (${PREV_APP_PID}), chưa chuyển sang PID mới"
    sleep 2
    continue
  fi

  listener_pids="$(get_port_listener_pids)"
  if [ -z "$listener_pids" ]; then
    last_check_reason="không đọc được PID đang lắng nghe cổng ${TARGET_PORT} qua lsof/ss (thiếu công cụ hoặc thiếu quyền đọc PID)"
    sleep 2
    continue
  fi

  pid_matches=0
  if printf '%s\n' "$listener_pids" | grep -qx "$pm2_pid"; then
    pid_matches=1
  fi

  if [ "$pid_matches" -ne 1 ]; then
    last_check_reason="cổng ${TARGET_PORT} đang bị PID khác giữ ($(printf '%s' "$listener_pids" | tr '\n' ' ')), không khớp PID ${pm2_pid} của ${APP_NAME}"
    sleep 2
    continue
  fi

  if ! check_health_ready; then
    last_check_reason="GET http://127.0.0.1:${TARGET_PORT}/api/v1/health/ready chưa trả 200"
    sleep 2
    continue
  fi

  ready=1
  break
done

if [ "$ready" -ne 1 ]; then
  warn "$APP_NAME không đạt trạng thái sẵn sàng trong ${HEALTH_TIMEOUT_SEC}s: ${last_check_reason}."
  pm2 logs "$APP_NAME" --lines 40 --nostream || true
  exit 1
fi

POST_PM2_JSON="$(fetch_pm2_jlist)"
STILL_ACTIVE_LEGACY=()
while IFS= read -r legacy_name; do
  [ -n "$legacy_name" ] && STILL_ACTIVE_LEGACY+=("$legacy_name")
done < <(extract_legacy_apps_from_json "$POST_PM2_JSON" active)

if [ "${#STILL_ACTIVE_LEGACY[@]}" -gt 0 ]; then
  warn "Phát hiện app cũ vẫn chưa ở trạng thái stopped trước khi pm2 save (${STILL_ACTIVE_LEGACY[*]}) — từ chối pm2 save để tránh chạy song song hai backend."
  exit 1
fi

CUTOVER_ACTIVE=0

if [ "$DELETE_LEGACY" -eq 1 ]; then
  LEGACY_TO_DELETE=()
  while IFS= read -r legacy_name; do
    [ -n "$legacy_name" ] && LEGACY_TO_DELETE+=("$legacy_name")
  done < <(extract_legacy_apps_from_json "$POST_PM2_JSON" all)
  if [ "${#LEGACY_TO_DELETE[@]}" -gt 0 ]; then
    log "Xoá app PM2 cũ khỏi danh sách PM2: ${LEGACY_TO_DELETE[*]}"
    pm2 delete "${LEGACY_TO_DELETE[@]}"
  fi
elif [ "${#ACTUALLY_STOPPED_LEGACY_APPS[@]}" -gt 0 ]; then
  warn "App PM2 cũ (${ACTUALLY_STOPPED_LEGACY_APPS[*]}) đang ở trạng thái stopped để rollback nhanh. Khi ổn định, chạy 'pm2 delete ${ACTUALLY_STOPPED_LEGACY_APPS[*]} && pm2 save' hoặc dùng '--delete-legacy'."
fi

pm2 save

log "Deploy hoàn tất ($APP_NAME đang phục vụ tại cổng $TARGET_PORT, PID $pm2_pid, /api/v1/health/ready == 200)"
pm2 status "$APP_NAME"
