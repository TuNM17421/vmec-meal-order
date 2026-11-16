#!/usr/bin/env bash
# Chuẩn bị VPS Ubuntu 24.04 mới thuê: tường lửa, chặn đăng nhập SSH bằng mật khẩu, tự cập nhật bản vá,
# cài Docker, Node.js 22 và Caddy. Chạy một lần bằng root hoặc sudo, SAU KHI đã đăng nhập được bằng SSH key.
#   sudo bash deploy/vps-setup.sh
# Xong thì làm tiếp README, mục "Chạy trên VPS", bước 3.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then echo "Chạy bằng sudo"; exit 1; fi

# Chỉ tắt đăng nhập bằng mật khẩu khi đã có ít nhất một SSH key, để không tự khóa mình ở ngoài.
if ! ls /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys >/dev/null 2>&1; then
  echo "Chưa thấy SSH key nào trong authorized_keys. Thêm key (ssh-copy-id) rồi chạy lại."; exit 1
fi

apt-get update
apt-get -y upgrade
apt-get install -y ufw fail2ban unattended-upgrades ca-certificates curl gnupg git debian-keyring debian-archive-keyring apt-transport-https

# Tường lửa: chỉ mở SSH, HTTP (để Caddy xin chứng chỉ) và HTTPS. Postgres và cổng 3000 không mở.
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# SSH: chỉ đăng nhập bằng key, không cho root đăng nhập bằng mật khẩu.
cat > /etc/ssh/sshd_config.d/10-vmec.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
CONF
systemctl reload ssh

systemctl enable --now fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades

# Swap 2 GB khi VPS ít hơn 3 GB RAM: npm ci và next build cần nhiều bộ nhớ hơn lúc chạy, thiếu thì bị kill giữa chừng.
if [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -lt 3000 ] && ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-vmec-swap.conf
fi

# Docker (kho chính thức) cho PostgreSQL. compose.yaml chỉ mở Postgres ở 127.0.0.1, nên Docker không mở cổng ra ngoài.
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi

# Node.js 22 cho toàn hệ thống (dịch vụ chạy bằng user vmec, không dùng nvm).
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# Caddy (kho chính thức) làm HTTPS.
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update
  apt-get install -y caddy
fi

id vmec >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin vmec

echo "Xong. Kiểm tra: ufw status; node -v; docker --version; caddy version"
