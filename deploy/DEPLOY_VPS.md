# Deploy lên VPS: hướng dẫn cho người hoặc agent chạy

Tài liệu này viết để một agent (ví dụ Claude Code CLI chạy trên laptop của chủ dự án) làm lần lượt từ trên xuống, hoặc người làm tay. Mọi lệnh chạy **trên laptop**, lệnh cho VPS đi qua `ssh`. Mỗi bước có lệnh kiểm tra: chỉ sang bước sau khi kiểm tra đạt.

## Thông số

| Mục | Giá trị |
|---|---|
| VPS | `root@160.187.229.99`, Ubuntu 24.04, 2 vCPU, 2 GB RAM, 30 GB |
| Địa chỉ app | `https://suatan.160-187-229-99.sslip.io` (sslip.io tự trỏ tên về IP, không cần cấu hình DNS) |
| Thư mục app trên VPS | `/opt/vmec-meal-order`, chạy bằng user `vmec` |
| Mã nguồn | nhánh `main` của https://github.com/TuNM17421/vmec-meal-order |

Đặt biến trong terminal của laptop trước khi làm (mọi bước bên dưới dùng 2 biến này):

```bash
VPS=root@160.187.229.99
DOMAIN=suatan.160-187-229-99.sslip.io
```

## Quy tắc bắt buộc (agent phải tuân theo)

1. **Chỉ dữ liệu mock.** Không chép database, file dump, `.env` hay bất kỳ file nào từ laptop lên VPS. Dữ liệu trên VPS chỉ sinh bằng `npm run db:seed`.
2. **Không đụng vào bí mật.** Không hỏi, nhập, in hay lưu mật khẩu VPS. Chỉ đăng nhập bằng SSH key có sẵn trên laptop. Không in nội dung `.env`, mật khẩu hay `DATABASE_URL` ra màn hình (nếu cần cho xem thì che bằng `***`).
3. **Không tự đặt `SEED_STAFF_PASSWORD`.** Bước 5 là điểm dừng: chủ dự án tự điền.
4. **Không mở thêm cổng.** Tường lửa chỉ 22, 80, 443. App nghe ở `127.0.0.1:3000`, Postgres ở `127.0.0.1:5432`.
5. **Không xóa dữ liệu khi chưa hỏi.** Không chạy `docker compose down -v`, `rm -rf` thư mục app, hay `npm run db:seed` lần hai sau khi đã có người dùng thử.
6. Bước nào lỗi: đọc log, tra bảng "Lỗi thường gặp" cuối tài liệu. Sửa được chắc chắn thì sửa và ghi lại đã sửa gì; không chắc thì dừng và báo.

---

## Bước 0. SSH bằng key (chủ dự án tự làm)

Agent chỉ kiểm tra:

```bash
ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new $VPS 'lsb_release -ds; free -h | head -2; df -h / | tail -1'
```

Đạt: in ra `Ubuntu 24.04...`, RAM và ổ đĩa, **không hỏi mật khẩu**.

Không đạt (`Permission denied`): agent **dừng**, nhờ chủ dự án tự chạy rồi làm lại bước 0:

```bash
test -f ~/.ssh/id_ed25519 || ssh-keygen -t ed25519
ssh-copy-id root@160.187.229.99      # tự nhập mật khẩu VPS ở đây
```

## Bước 1. Chuẩn bị VPS

Tường lửa, SSH chỉ dùng key, fail2ban, tự cập nhật bản vá, swap 2 GB, Docker, Node.js 22, Caddy, user `vmec`.

```bash
ssh $VPS 'rm -rf /tmp/vmec && git clone -q https://github.com/TuNM17421/vmec-meal-order.git /tmp/vmec 2>/dev/null || (apt-get update -q && apt-get install -yq git && git clone -q https://github.com/TuNM17421/vmec-meal-order.git /tmp/vmec)'
ssh $VPS 'DEBIAN_FRONTEND=noninteractive bash /tmp/vmec/deploy/vps-setup.sh' 2>&1 | tail -20
```

Mất khoảng 3–8 phút. Script tắt đăng nhập SSH bằng mật khẩu, nên ngay sau đó kiểm tra lại key vẫn vào được:

```bash
ssh -o BatchMode=yes $VPS 'ufw status | grep -E "^(22|80|443)" ; node -v; docker --version; docker compose version; caddy version; swapon --show; id vmec'
```

Đạt: ufw có đúng 3 dòng cổng 22 (OpenSSH), 80, 443; `node` từ v22; có Docker, Compose v2, Caddy; swap 2G; user `vmec` tồn tại.

## Bước 2. Lấy mã nguồn

```bash
ssh $VPS 'test -d /opt/vmec-meal-order/.git && echo "Đã có, bỏ qua clone" || git clone -q https://github.com/TuNM17421/vmec-meal-order.git /opt/vmec-meal-order'
ssh $VPS 'cd /opt/vmec-meal-order && git log --oneline -1'
```

## Bước 3. Tạo `.env` trên VPS

Mật khẩu Postgres sinh ngẫu nhiên ngay trên VPS, không ai phải thấy. Không ghi đè nếu đã có `.env`.

```bash
ssh $VPS "cd /opt/vmec-meal-order && if test -f .env; then echo 'Đã có .env, không ghi đè'; else
  PW=\$(openssl rand -hex 16)
  sed -e \"s/DOI_MAT_KHAU/\$PW/g\" -e \"s|DOI_KHOA_MA_HOA|\$(openssl rand -base64 32)|\" .env.example > .env
  echo 'POSTGRES_PORT=5432' >> .env
  echo 'PUBLIC_BASE_URL=\"https://$DOMAIN\"' >> .env
fi
mkdir -p storage/anh-mon
chown -R vmec:vmec /opt/vmec-meal-order && chmod 600 .env"
```

Kiểm tra (che mật khẩu):

```bash
ssh $VPS "cd /opt/vmec-meal-order && grep -E '^(POSTGRES_PORT|DATABASE_URL|PUBLIC_BASE_URL|HOST|PORT)=' .env | sed -E 's/:[^:@]+@/:***@/'; grep -c 'DOI_MAT_KHAU\|DOI_KHOA_MA_HOA' .env"
```

Đạt: `DATABASE_URL` có `127.0.0.1:5432/meal_dev`, `PUBLIC_BASE_URL` đúng địa chỉ, `HOST=127.0.0.1`, và dòng cuối in `0` (không còn chữ `DOI_MAT_KHAU`, `DOI_KHOA_MA_HOA`). `.env` có `DATA_ENCRYPTION_KEY` (khóa mã hóa dữ liệu mật): chủ dự án cất một bản khóa ở nơi khác VPS, xem `docs/ma-hoa-du-lieu.md`. Không có dòng `COOKIE_SECURE` (để mặc định vì có HTTPS).

## Bước 4. Database, thư viện, build

```bash
ssh $VPS 'cd /opt/vmec-meal-order && docker compose up -d && for i in $(seq 1 30); do docker compose ps db | grep -q healthy && break; sleep 2; done; docker compose ps'
```

Đạt: cột STATUS có `(healthy)`.

```bash
ssh $VPS 'cd /opt/vmec-meal-order && sudo -u vmec npm ci --no-audit --no-fund 2>&1 | tail -3'
ssh $VPS 'cd /opt/vmec-meal-order && sudo -u vmec npx next telemetry disable >/dev/null && sudo -u vmec npx prisma migrate deploy 2>&1 | tail -3'
ssh $VPS 'cd /opt/vmec-meal-order && sudo -u vmec npm run build 2>&1 | tail -15'
```

Đạt: `npm ci` không báo lỗi; migrate báo `All migrations have been successfully applied`; build kết thúc không có `Error` / `Failed to compile`. Build mất khoảng 2–6 phút trên 2 GB RAM (có dùng swap).

## Bước 5. ĐIỂM DỪNG: chủ dự án tự đặt mật khẩu đăng nhập

Agent **dừng ở đây**, báo kết quả các bước 0–4 và nhờ chủ dự án tự làm:

```bash
ssh root@160.187.229.99
nano /opt/vmec-meal-order/.env
# sửa dòng SEED_STAFF_PASSWORD="doi-mat-khau-ngay" thành mật khẩu dài của bạn,
# chỉ dùng chữ, số và dấu gạch ngang, ví dụ SEED_STAFF_PASSWORD="bep-vinmec-2026-xxxx"
# Ctrl+O, Enter, Ctrl+X để lưu và thoát
exit
```

Mật khẩu này dùng chung cho 4 tài khoản thử `bep`, `pvp`, `dieuduong`, `admin`. Sau khi đăng nhập được, có thể đổi riêng từng tài khoản ở `/admin/accounts`.

Chủ dự án báo xong thì agent kiểm tra (không in giá trị):

```bash
ssh $VPS 'cd /opt/vmec-meal-order && grep -q "^SEED_STAFF_PASSWORD=\"doi-mat-khau-ngay\"" .env && echo "CHUA DOI" || (grep -q "^SEED_STAFF_PASSWORD=" .env && echo "Da dat")'
```

Chỉ sang bước 6 khi in `Da dat`.

## Bước 6. Dữ liệu mock

```bash
ssh $VPS 'cd /opt/vmec-meal-order && sudo -u vmec bash -c "set -a; . ./.env; set +a; npm run db:seed && npm run db:seed:phieu" 2>&1 | tail -8'
```

Đạt: không có `Error`. (Nạp `.env` trước để seed dùng đúng `SEED_STAFF_PASSWORD`.)

## Bước 7. Chạy nền bằng systemd, sao lưu hằng ngày

```bash
ssh $VPS 'cd /opt/vmec-meal-order && cp deploy/vmec-meal.service deploy/vmec-meal-backup.service deploy/vmec-meal-backup.timer /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now vmec-meal vmec-meal-backup.timer'
sleep 8
ssh $VPS 'systemctl is-active vmec-meal; curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/dang-nhap; systemctl list-timers vmec-meal-backup.timer --no-pager | head -3'
```

Đạt: `active`, `200`, timer có lịch chạy kế tiếp. Lỗi thì xem `ssh $VPS 'journalctl -u vmec-meal -n 50 --no-pager'`.

## Bước 8. HTTPS bằng Caddy

```bash
ssh $VPS "sed 's/suatan.example.vn/$DOMAIN/' /opt/vmec-meal-order/deploy/Caddyfile > /etc/caddy/Caddyfile && caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && systemctl reload caddy"
for i in $(seq 1 12); do code=$(curl -s -o /dev/null -w "%{http_code}" https://$DOMAIN/dang-nhap); echo $code; [ "$code" = 200 ] && break; sleep 10; done
```

Đạt: in `200` (lần đầu Caddy xin chứng chỉ Let's Encrypt, có thể mất tới 1–2 phút). Lỗi chứng chỉ thì xem `ssh $VPS 'journalctl -u caddy -n 50 --no-pager'`.

## Bước 9. Kiểm tra cuối

```bash
ssh $VPS '/opt/vmec-meal-order/deploy/backup.sh | tail -3'                 # sao lưu chạy được
ssh $VPS 'ss -ltnp | grep -E ":(3000|5432)\b"'                              # cả hai chỉ ở 127.0.0.1
curl -sI https://$DOMAIN/dang-nhap | grep -iE "^(HTTP|strict-transport)"    # HTTP/2 200 và có HSTS
curl -s -o /dev/null -w "%{http_code}\n" --max-time 5 http://160.187.229.99:3000/ || true   # phải lỗi kết nối hoặc 000
```

Rồi mở `https://suatan.160-187-229-99.sslip.io/dang-nhap` trên trình duyệt, đăng nhập `admin` bằng mật khẩu ở bước 5.

Agent báo lại cho chủ dự án: địa chỉ, kết quả từng bước 6–9, và mọi chỗ đã phải sửa so với tài liệu.

---

## Cập nhật bản mới về sau

```bash
ssh $VPS 'cd /opt/vmec-meal-order && sudo -u vmec ./deploy/update.sh main 2>&1 | tail -5 && systemctl restart vmec-meal && sleep 5 && systemctl is-active vmec-meal'
```

`update.sh` lấy mã mới, `npm ci`, chạy migration, mã hóa dữ liệu mật còn chữ trần (`npm run db:encrypt`), build. Lần đầu cập nhật lên bản có mã hóa mà `.env` chưa có `DATA_ENCRYPTION_KEY` thì `update.sh` tự sinh khóa và nhắc cất một bản. Không chạy lại `db:seed` khi cập nhật (lệnh này xóa sạch dữ liệu mock đang có).

### Cập nhật có đổi cấu trúc DB (giữ nguyên dữ liệu)

`update.sh` tự chạy migration nhưng không tự sao lưu. Bản có thư mục mới trong `prisma/migrations` thì làm theo thứ tự này, không đạt bước nào thì dừng:

```bash
# 1. Ghi lại commit đang chạy (để quay lại) và sao lưu
ssh $VPS 'cd /opt/vmec-meal-order && sudo -u vmec git rev-parse HEAD | tee /root/vmec-truoc-cap-nhat.txt && ./deploy/backup.sh'
# 2. File sao lưu đọc được (in số bảng, phải lớn hơn 0)
ssh $VPS 'f=$(ls -t /var/backups/vmec-meal/*.dump | head -1); docker exec -i vmec-meal-db pg_restore -l < "$f" | grep -c "TABLE DATA"'
# 3. Đếm dữ liệu trước
DEM='docker exec vmec-meal-db psql -U meal -d meal_dev -Atc "SELECT (SELECT count(*) FROM admission),(SELECT count(*) FROM meal_order),(SELECT count(*) FROM dish),(SELECT count(*) FROM menu_item),(SELECT count(*) FROM staff_user)"'
ssh $VPS "$DEM"
# 4. Cập nhật; chỉ khởi động lại khi update.sh xong hết (pipefail: lỗi không bị tail che)
ssh $VPS 'set -o pipefail; cd /opt/vmec-meal-order && sudo -u vmec ./deploy/update.sh main 2>&1 | tail -15 && systemctl restart vmec-meal && sleep 8 && systemctl is-active vmec-meal && sudo -u vmec npx prisma migrate status | tail -2'
# 5. Đếm lại, phải giống bước 3 (trừ phần người dùng vừa thêm)
ssh $VPS "$DEM"
```

Không dùng `prisma migrate reset`, `migrate dev`, `db push` hay `db:seed` trên VPS: các lệnh này có thể xóa dữ liệu.

Lỗi sau khi cập nhật: xem migration vừa chạy. Nếu chỉ thêm cột thì không cần gỡ, quay về mã cũ (`git checkout` commit ở bước 1, `npm ci`, `npm run build`, khởi động lại). Chỉ khôi phục từ file sao lưu khi dữ liệu thật sự hỏng, và hỏi chủ dự án trước vì mất mọi thứ nhập sau lúc sao lưu.

## Khi có tên miền riêng

Trỏ bản ghi A của tên miền về `160.187.229.99`, rồi trên VPS: sửa `PUBLIC_BASE_URL` trong `.env`, chạy lại bước 8 với `DOMAIN=<tên-miền-mới>`, `systemctl restart vmec-meal`, và in lại tờ QR ở `/admin/rooms`.

## Lỗi thường gặp

| Lỗi | Nguyên nhân | Cách sửa |
|---|---|---|
| `Permission denied (publickey)` | Chưa chép SSH key | Bước 0, chủ dự án tự chạy `ssh-copy-id` |
| `vps-setup.sh` báo "Chưa thấy SSH key nào" | Như trên | Như trên |
| `npm ci` hoặc `npm run build` bị `Killed` | Hết RAM | Kiểm tra `swapon --show` có 2G; nếu không, chạy lại bước 1 |
| `P1000 Authentication failed` | Mật khẩu trong `DATABASE_URL` khác `POSTGRES_PASSWORD` | So 2 giá trị trong `.env` (không in ra). Nếu DB mới tạo và chưa có dữ liệu cần giữ, hỏi chủ dự án trước khi `docker compose down -v` |
| `P1001 Can't reach database server` | Container chưa chạy | `docker compose ps`, `docker compose logs db --tail 20` |
| `vmec-meal` không `active` | Lỗi khi start | `journalctl -u vmec-meal -n 50`; thường do chưa build (bước 4) |
| Caddy không xin được chứng chỉ | Cổng 80/443 bị chặn ở tường lửa của nhà cung cấp, hoặc giới hạn của Let's Encrypt | Kiểm tra firewall trên trang quản lý VPS mở 80 và 443; xem `journalctl -u caddy` |
| Đăng nhập xong bị đá ra trang đăng nhập | Vào bằng `http://` nên cookie Secure không được lưu | Luôn vào bằng `https://` |
| Upload ảnh món lỗi | Thiếu thư mục `storage` | `mkdir -p /opt/vmec-meal-order/storage/anh-mon && chown -R vmec:vmec /opt/vmec-meal-order/storage`, restart |
