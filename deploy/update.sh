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

# Khóa mã hóa dữ liệu mật (docs/ma-hoa-du-lieu.md). Chưa có thì sinh một lần; có rồi thì không bao giờ đổi.
if ! grep -q '^DATA_ENCRYPTION_KEY=' .env; then
  printf '\n# Khóa mã hóa dữ liệu mật trong DB. KHÔNG đổi, KHÔNG xóa; cất một bản ở nơi khác máy này.\nDATA_ENCRYPTION_KEY="%s"\n' "$(openssl rand -base64 32)" >> .env
  echo "!! Đã sinh DATA_ENCRYPTION_KEY mới trong .env. Cất một bản khóa ở nơi khác máy chủ (mất khóa là mất PID, ngày sinh, ghi chú)."
fi

npx prisma migrate deploy
# Mã hóa dữ liệu cũ còn chữ trần, điền băm tra cứu PID. Không còn gì thì không đổi gì.
npm run db:encrypt
npm run build
echo "Xong. Khởi động lại: sudo systemctl restart vmec-meal"
