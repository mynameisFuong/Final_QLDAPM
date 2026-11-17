#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Không tìm thấy Node.js. Cần Node 22." >&2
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

echo "==> Cài dependencies"
npm ci

echo "==> Build production"
npm run build

echo "==> Khởi động / reload pm2"
mkdir -p logs
if pm2 describe martech100-fe >/dev/null 2>&1; then
  pm2 reload ecosystem.config.js --update-env
else
  pm2 start ecosystem.config.js
fi

pm2 save

echo "==> Xong. Xem log bằng: pm2 logs martech100-fe"
