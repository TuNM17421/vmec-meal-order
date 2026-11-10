#!/usr/bin/env bash
# Cập nhật bản đang chạy: lấy mã mới, cài thư viện, chạy migration, build, khởi động lại.
# Chạy bằng user vmec từ thư mục app: sudo -u vmec ./deploy/update.sh  (rồi sudo systemctl restart vmec-meal)
set -euo pipefail
cd "$(dirname "$0")/.."

BRANCH="${1:-main}"
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"
npm ci
npx prisma migrate deploy
npm run build
echo "Xong. Khởi động lại: sudo systemctl restart vmec-meal"
