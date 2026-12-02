# vmec-meal-order

Hệ thống đặt suất ăn cho bệnh nhân nội trú của phòng Bếp. Bệnh nhân hoặc người nhà quét QR tại phòng để đặt món cho 3 bữa và đặt thêm suất khách. Nhân viên phục vụ phòng (PVP) lên tận những phòng chưa đặt để hỏi. Bếp nấu theo bảng tổng hợp.

> **Dữ liệu người bệnh chỉ nằm trong Postgres trên máy chạy hệ thống.** Tên vẫn dùng nhãn mock ("Bệnh nhân A", "Bệnh nhân B"…), không nhập họ tên hay chẩn đoán. PID, giới tính, ngày sinh điều dưỡng nhập theo hồ sơ (từ 15/11), nên không đẩy bản sao DB, file dump hay ảnh chụp có PID thật lên Git, Drive hay nơi công khai.

## Quy tắc cốt lõi

- Mỗi lượt nằm viện, mỗi ngày, mỗi bữa có **đúng một phiếu**. Ràng buộc này nằm trong PostgreSQL (`meal_order` duy nhất theo `admission_id, service_date, meal`). Đặt lần đầu là tạo phiếu, mọi lần đổi sau đó là sửa chính phiếu đó.
- Mỗi phiếu có đúng 1 suất bệnh nhân (đã gồm viện phí) và 0 hoặc nhiều suất khách (tính vào viện phí khi ra viện). Trên 10 suất khách trong một bữa thì phải xác nhận lại.
- Sửa phiếu dùng khóa lạc quan (`version`): nếu người khác vừa sửa, lần lưu bị từ chối và trả về bản mới nhất.
- Qua giờ chốt thì phiếu bị khóa. Chỉ điều dưỡng hoặc bếp được sửa sau giờ chốt, và phải ghi lý do.
- Ra viện KHÔNG tự hủy phiếu (chưa nối Orion Health). Người bệnh hoặc người nhà phải nhắc hủy; khi đó các phiếu chưa qua giờ chốt được hủy và ghi lý do. Không nhắc thì phiếu vẫn nấu và tính vào viện phí. Phiếu đã chốt luôn giữ nguyên.
- Phòng chưa đặt không có suất mặc định: PVP lên tận phòng hỏi.
- Mọi thay đổi được ghi vào `order_event`. Bảng này chỉ cho thêm, không cho sửa.

Toàn bộ quy tắc nằm trong `src/server/orders.ts`, có bài kiểm thử ở `tests/orders.test.ts`.

## Cài đặt trên máy local (Ubuntu + Docker)

Các bước dưới đây viết để người hoặc agent chạy lần lượt từ trên xuống. Bước nào cũng có lệnh kiểm tra: chỉ sang bước sau khi kiểm tra đạt. Mọi lệnh chạy từ thư mục gốc của repo (thư mục có `package.json`). Bước nào báo lỗi thì tra bảng "Lỗi thường gặp" ngay bên dưới.

**Giới hạn bắt buộc khi cài (cả người và agent):**

- Mọi dữ liệu chỉ nằm trên máy này. PostgreSQL chỉ mở ở `127.0.0.1`, không mở cổng ra mạng, không dùng database trên cloud. Ngoại lệ duy nhất là VPS riêng chỉ chứa dữ liệu mock (mục "Chạy trên VPS").
- Không mở tunnel, ngrok hay chia sẻ địa chỉ ra ngoài nếu chủ dự án chưa đồng ý.
- Không commit hoặc gửi file `.env` đi đâu. Khi dán log, che mật khẩu.
- Không chạy `npm audit fix --force` (nâng phiên bản lớn, dễ hỏng ứng dụng).
- Chỉ dùng dữ liệu mock từ `npm run db:seed`, không nhập dữ liệu bệnh nhân thật.

### Bước 0. Kiểm tra công cụ

```bash
node -v                  # cần v22 trở lên
npm -v
git --version
docker --version
docker compose version   # cần Docker Compose v2 ("docker compose", không phải "docker-compose")
```

### Bước 1. Quyền dùng Docker

```bash
docker ps
```

Nếu báo `permission denied while trying to connect to the docker API at unix:///var/run/docker.sock`, thêm user vào nhóm `docker` (cần sudo, làm một lần):

```bash
sudo usermod -aG docker $USER
newgrp docker            # hoặc đăng xuất rồi đăng nhập lại
docker ps                # phải chạy được, không báo lỗi
```

Nếu báo `Cannot connect to the Docker daemon`, bật dịch vụ: `sudo systemctl enable --now docker`.

### Bước 2. Lấy mã nguồn

```bash
git clone https://github.com/TuNM17421/vmec-meal-order.git
cd vmec-meal-order
git checkout tuan-4-pvp-dieu-phoi     # nhánh mới nhất cho tới khi các PR được merge
git pull
```

### Bước 3. Chọn cổng cho PostgreSQL

```bash
ss -ltn | grep -E ':5432\b' || echo "5432 trống"
```

- In ra `5432 trống`: dùng `PG_PORT=5432`.
- In ra một dòng đang nghe ở 5432 (thường là PostgreSQL cài sẵn bằng apt): dùng `PG_PORT=5433`. Không cần gỡ bản cài sẵn.

### Bước 4. Tạo file `.env`

Chỉ làm khi chưa có `.env`. Đoạn dưới sinh một mật khẩu ngẫu nhiên chỉ gồm chữ và số (ký tự `@ : / # ?` làm hỏng URL kết nối), rồi điền cùng mật khẩu và cổng vào cả 3 chỗ:

```bash
PG_PORT=5432             # hoặc 5433 theo bước 3
test -f .env && echo "Đã có .env, không ghi đè" || {
  PW=$(openssl rand -hex 16)
  sed -e "s/DOI_MAT_KHAU/$PW/g" -e "s/127.0.0.1:5432/127.0.0.1:$PG_PORT/g" -e "s|DOI_KHOA_MA_HOA|$(openssl rand -base64 32)|" .env.example > .env
  echo "POSTGRES_PORT=$PG_PORT" >> .env
}
grep -E '^(POSTGRES_PORT|DATABASE_URL|TEST_DATABASE_URL)=' .env | sed -E 's/:[^:@]+@/:***@/'
```

Kiểm tra: 2 URL phải có cùng cổng với `POSTGRES_PORT`.

Đoạn trên cũng sinh `DATA_ENCRYPTION_KEY`, khóa mã hóa PID, ngày sinh, mã đặt món, chữ ký và ghi chú trong DB. Mất khóa là không đọc lại được các dữ liệu đó, kể cả từ bản sao lưu: xem [docs/ma-hoa-du-lieu.md](docs/ma-hoa-du-lieu.md).

Nếu đã có `.env` từ lần thử trước và từng gặp lỗi P1000, cài lại sạch: `mv .env .env.bak && docker compose down -v`, rồi chạy lại đoạn trên.

### Bước 5. Chạy PostgreSQL bằng Docker

```bash
docker compose up -d
for i in $(seq 1 30); do docker compose ps db | grep -q healthy && break; sleep 2; done
docker compose ps        # cột STATUS phải có (healthy)
docker compose exec db psql -U meal -d meal_dev -c "select 1" -c "\l meal_test"
```

Container tên `vmec-meal-db`, dữ liệu nằm trong volume `vmec-meal-order_pgdata` trên máy này. Lần chạy đầu tự tạo 2 database `meal_dev` (chạy ứng dụng) và `meal_test` (bài kiểm thử, bị xóa mỗi lần chạy test).

### Bước 6. Cài thư viện và dựng bảng

```bash
npm ci
npx next telemetry disable          # không gửi thống kê ra ngoài
npx prisma migrate deploy           # dựng bảng trong meal_dev, không hỏi gì
```

Kiểm tra: dòng cuối báo `All migrations have been successfully applied` hoặc `No pending migrations to apply`.

(`npm run db:migrate` là `prisma migrate dev`, dành cho lúc sửa schema, có thể hỏi tương tác nên agent không dùng khi cài.)

### Bước 7. Dữ liệu mock

```bash
npm run db:seed          # xóa sạch rồi sinh lại toàn bộ dữ liệu mock
npm run db:seed:phieu    # thêm phiếu mẫu cho hôm nay và ngày mai
```

`npm run db:seed:phieu` chỉ chạy được ngay sau `db:seed`. Chạy lại lần hai sẽ báo `VERSION_CONFLICT` vì phiếu đã có; muốn làm lại thì chạy cả hai lệnh lại từ đầu.

### Bước 8. Chạy bài kiểm thử

```bash
npm test                 # dùng meal_test, phải báo toàn bộ bài đạt (passed)
```

### Bước 9. Chạy ứng dụng

Chạy thử khi đang phát triển:

```bash
npm run dev              # mở http://localhost:3000
```

Hoặc bản build (nhanh hơn, giống lúc dùng thật):

```bash
npm run build
npx next start -H 127.0.0.1 -p 3000
```

Kiểm tra từ terminal khác: `curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/dang-nhap` phải in `200`.

Đăng nhập bằng một trong 4 tài khoản thử, mật khẩu chung `doi-mat-khau-ngay` (hoặc giá trị `SEED_STAFF_PASSWORD` trong `.env`):

| Tài khoản | Vai trò | Màn chính |
|---|---|---|
| `bep` | Bếp | `/kitchen/board`, thực đơn |
| `pvp` | Phục vụ phòng | `/room-service`, `/room-service/rounds` |
| `dieuduong` | Điều dưỡng | `/nurse`, cấp mã, in QR |
| `admin` | Quản trị | mọi khu |

Người nhà không cần tài khoản: đăng nhập `dieuduong`, cấp mã cho một phòng, mở đường dẫn QR `/rooms/<mã>` rồi nhập mã 4 số.

### Lỗi thường gặp

| Lỗi | Nguyên nhân | Cách sửa |
|---|---|---|
| `permission denied ... /var/run/docker.sock` | User chưa ở nhóm `docker` | Bước 1 |
| `Bind for 127.0.0.1:5432 failed: port is already allocated` | Cổng 5432 đã có PostgreSQL khác | Đặt `POSTGRES_PORT=5433` và đổi cổng trong 2 URL ở `.env`, rồi `docker compose up -d` |
| `P1000: Authentication failed ... for meal` | Mật khẩu trong URL khác `POSTGRES_PASSWORD`, hoặc đang kết nối nhầm vào PostgreSQL cài sẵn, hoặc volume đã tạo trước đó với mật khẩu cũ | Kiểm tra lại bước 4. Nếu đúng cả mà vẫn lỗi: `docker compose down -v && docker compose up -d` (xóa database trong Docker, an toàn vì chỉ có dữ liệu mock) |
| `P1001: Can't reach database server` | Container chưa chạy hoặc sai cổng | `docker compose ps`, `docker compose logs db \| tail -20` |
| `required variable POSTGRES_PASSWORD is missing` | `.env` thiếu dòng `POSTGRES_PASSWORD` (tạo từ bản `.env.example` cũ) | Thêm dòng đó, trùng mật khẩu trong URL |
| `Thiếu TEST_DATABASE_URL` khi chạy test | `.env` thiếu dòng này | Thêm theo `.env.example` |
| `VERSION_CONFLICT` khi `db:seed:phieu` | Đã có phiếu mẫu | Chạy `npm run db:seed` rồi `npm run db:seed:phieu` |
| `EADDRINUSE :3000` | Đã có server khác ở cổng 3000 | Tắt server cũ, hoặc chạy cổng khác `-p 3001` |

Dừng và xóa:

```bash
docker compose stop      # tắt database, giữ dữ liệu
docker compose start     # bật lại
docker compose down -v   # xóa hẳn container và dữ liệu
```

Không dùng Docker thì cài PostgreSQL 16 trực tiếp (`sudo apt install postgresql`), tạo user `meal` có mật khẩu và 2 database `meal_dev`, `meal_test` thuộc user đó, rồi làm tiếp từ bước 4.

Nếu Docker báo `permission denied` khi mở `/var/run/docker.sock`, tài khoản hiện tại chưa có quyền chạy Docker. Dùng `sudo docker compose up -d --wait` hoặc nhờ quản trị viên cấp quyền Docker, rồi chạy lại bước kiểm tra. Không đổi socket sang quyền ghi cho tất cả người dùng.

File `docker/postgres/init.sql` chỉ tạo `meal_test` khi volume được khởi tạo lần đầu. Đổi `POSTGRES_PASSWORD` trong `.env` không đổi mật khẩu trong volume đã tồn tại; cần dùng mật khẩu cũ hoặc đổi mật khẩu role trong PostgreSQL. Không xóa volume để xử lý nếu cần giữ dữ liệu.

`npm run db:seed` xóa sạch dữ liệu rồi sinh lại: 7 khoa, 104 phòng theo bảng phòng của viện, 12 lượt nằm viện mock, thực đơn Chung và Ở cữ đúng ngày 16/11 đến 22/11/2026 theo file thực đơn của viện (`prisma/seed-menu.ts`), món thường trực, 4 tài khoản thử (`bep`, `pvp`, `dieuduong`, `admin`, mật khẩu lấy từ `SEED_STAFF_PASSWORD`). Giờ chốt: sáng 20:00 hôm trước, trưa 08:00, tối 14:00; giá suất khách sáng 60.000 đ, trưa và tối 120.000 đ. Các tuần sau bếp đăng qua màn Đăng từ Excel.

## Màn hình đã có (tuần 2)

Đăng nhập tại `/login` bằng tài khoản thử. Sai mật khẩu 5 lần thì tài khoản khóa 15 phút; phiên đăng nhập hết hạn sau 12 giờ.

| Trang | Ai vào được | Việc |
| --- | --- | --- |
| `/` | Mọi nhân viên | Số phòng đã đặt và số suất hôm nay |
| `/kitchen/menus` | Bếp, admin | Thực đơn từng tuần: thêm, bỏ món; chép tuần trước; đăng từ Excel theo 3 bước (tải file, kiểm tra xem trước, đăng) |
| `/kitchen/dishes` | Bếp, admin | Danh mục món và giá suất khách |
| `/nurse` | Điều dưỡng, admin | Danh sách phòng bên trái, chi tiết bên phải: nhận bệnh nhân, chế độ ăn, kiêng khem, cấp lại mã, sửa phiếu (sau giờ chốt phải ghi lý do), chuyển phòng, hủy giúp từng bữa khi người bệnh nhờ, ra viện |

### Trang QR của người bệnh và người nhà (tuần 3)

Mỗi phòng có một mã QR cố định dẫn tới `/rooms/<mã>`. Điều dưỡng in tờ A5 dán phòng ở `/nurse/qr-codes` (hoặc nút "In tờ QR dán phòng" trên màn mã đặt món). Người nhà quét QR, nhập mã 4 số điều dưỡng đưa, rồi:

- xem 3 bữa của hôm nay và 3 ngày tới, đặt hoặc sửa trước giờ chốt, "đặt giống hôm nay" cho ngày mai;
- chọn món suất bệnh nhân (món không hợp chế độ ăn bị khóa), lưu ý cho bếp, suất khách có giá (trên 10 suất phải xác nhận);
- nếu PVP hoặc điều dưỡng vừa sửa cùng phiếu, màn hình hiện chỗ khác nhau để chọn giữ bản nào;
- tự hủy các bữa chưa chốt khi sắp ra viện, hoàn tác được tới giờ chốt;
- xem thực đơn 7 ngày tới, có giá suất khách.

Phiên của người nhà lưu ở bảng `patient_session` (cookie chỉ giữ token ngẫu nhiên, chỉ gửi kèm trang của đúng phòng). Phiên mất hiệu lực khi điều dưỡng cấp mã mới, khi ra viện hoặc chuyển phòng, hoặc sau 7 ngày. Nhập sai mã 5 lần thì khóa 15 phút. Mã QR được vẽ ngay trên máy chủ, không gọi dịch vụ ngoài. Khi đã có tên miền cố định, đặt `PUBLIC_BASE_URL` để QR in ra luôn trỏ đúng địa chỉ.

Quy tắc thực đơn: bữa đã qua giờ chốt thì khóa; bỏ món đang có phiếu chọn thì các phiếu đó được đánh dấu để chọn lại; thường lệ sáng 3, trưa 4, tối 4 món (vượt chỉ cảnh báo); file Excel có một dòng lỗi thì không áp dụng dòng nào. Bữa nào có trong file được thay bằng đúng danh sách trong file, bữa không có trong file giữ nguyên.

Màn hình điều dưỡng chỉ nhận nhãn dạng "Bệnh nhân A" (chữ in hoa A–Z, tối đa 3 chữ). Máy chủ từ chối mọi nhãn khác để không ai lỡ nhập tên thật.

Nhận bệnh nhân (theo HMMS): khoa và phòng lấy theo phòng đang chọn, không sửa được; mỗi phòng một người nên giường cố định G1. Ô "Bệnh nhân" tìm theo PID hoặc nhãn trong các lượt nằm viện trước để điền sẵn PID, giới tính, ngày sinh; máy quét mã vạch dạng bàn phím quét thẳng vào ô này rồi Enter. Người mới thì nhập tay. Một PID chỉ có một lượt nằm viện đang mở. Chưa có API HIS nên chưa tìm được người chưa từng nằm ở đây.

### Máy tính bảng PVP và bảng điều phối của bếp (tuần 4)

Phục vụ phòng (tài khoản `pvp`):

- `/room-service`: tổng quan khoa, mỗi phòng một ô theo bữa (đã đặt, chưa đặt, cần chọn lại), tự làm mới;
- `/room-service/rounds`: đi từng phòng, chọn món cho 3 bữa, lưu ý kiêng, suất khách, "sao chép đơn hôm nay", lưu xong tự sang phòng kế tiếp. Bữa đã chốt bị từ chối riêng, các bữa khác vẫn lưu;
- phiếu bị bếp rút món hoặc đổi chế độ ăn hiện cảnh báo để chọn lại;
- mất Wi-Fi thì phiếu được giữ trên máy (localStorage) và tự gửi khi có mạng lại; nếu người khác vừa sửa cùng phiếu thì báo để tải lại.

Bếp (tài khoản `bep`), `/kitchen/board`: đếm ngược giờ chốt, tổng suất theo món và theo chế độ ăn, lưu ý kiêng của từng phòng, phòng chưa đặt, các phiếu đổi sau giờ chốt (kèm lý do). Nút in phiếu tích món dán khay (`?loai=phieu`) và bảng kê suất khách để tính viện phí (`?loai=khach`).

### Thu khay, đánh giá bữa ăn và quản trị (tuần 5)

- **PVP-03** `/room-service/tray-returns`: từ giờ bắt đầu phát (sáng 07:00–08:00, trưa 11:00–12:00, tối 18:00–19:00), PVP bấm Hết, Một nửa hoặc Ít cho từng khay; bỏ thừa thì chọn lý do. Bấm là lưu ngay.
- **BN-08** `/rooms/<mã>/ratings`: người bệnh hoặc người nhà chấm 1 đến 5 sao các bữa đã phát của hôm nay và hôm qua, chọn nhận xét nhanh, góp ý tối đa 300 ký tự. Chuỗi số dài (số điện thoại, số hồ sơ) tự bị che thành `***` trước khi lưu.
- **BEP-05** `/kitchen/tray-returns`: báo cáo tuần cho bếp trưởng: tỷ lệ ăn hết, bỏ thừa, chưa ghi; món bị bỏ thừa nhiều kèm lý do; điểm sao và nhận xét của người nhà. In được.
- **AD-01** `/admin/accounts`: thêm tài khoản (mật khẩu tạm hiện một lần), đổi vai trò, mở khóa sau 5 lần sai, đặt lại mật khẩu, khóa tài khoản. Đặt lại mật khẩu hoặc khóa thì mọi máy đang đăng nhập bị đăng xuất.
- **AD-02** `/admin/rooms`: thêm khoa, thêm phòng, chọn phòng để in tờ QR (ghi nhận ngày in), đổi mã QR khi tờ cũ bị lộ (tờ cũ và phiên người nhà đang mở hết hiệu lực ngay).
- **AD-03** `/admin/settings`: giờ chốt, số món thường lệ, danh mục chế độ ăn và kiêng khem. Giờ chốt mới được hẹn áp dụng từ ngày phục vụ sớm nhất mà không bữa nào đang mở bị khóa sớm hay mở lại.

## Lệnh thường dùng

| Lệnh | Việc |
| --- | --- |
| `npm run dev` | Chạy bản phát triển |
| `npm test` | Chạy bài kiểm thử (dùng `TEST_DATABASE_URL`, sẽ xóa dữ liệu trong đó) |
| `npm run typecheck` | Sinh kiểu cho route rồi kiểm tra kiểu TypeScript |
| `npm run lint` | ESLint |
| `npm run db:migrate` | Tạo hoặc áp dụng migration khi sửa `prisma/schema.prisma` |
| `npm run db:deploy` | Áp dụng migration đã có khi setup máy hoặc cập nhật mã nguồn |
| `npm run db:encrypt` | Mã hóa dữ liệu mật còn lưu chữ trần (dữ liệu trước khi có mã hóa). Chạy lại bao nhiêu lần cũng được |
| `npm run db:seed` | Sinh lại dữ liệu mock |
| `npm run db:seed:phieu` | Thêm phiếu mock hôm nay và ngày mai cho 12 bệnh nhân đầu (chạy sau `db:seed`) |
| `npm run db:studio` | Xem dữ liệu trong trình duyệt |

## Chạy hẳn trên máy Ubuntu (systemd)

Sau khi đã cài xong theo mục "Cài đặt trên máy local" và chạy thử được, chuyển sang chạy nền để máy khởi động lại vẫn tự lên. Mọi dữ liệu vẫn nằm trên máy này.

```bash
# 1. Node.js 22 cài cho toàn hệ thống (không dùng nvm trong thư mục home, vì dịch vụ chạy bằng user riêng)
node -v && which node                    # phải là /usr/bin/node hoặc /usr/local/bin/node

# 2. User riêng cho ứng dụng và thư mục /opt/vmec-meal-order
sudo useradd --system --create-home --shell /usr/sbin/nologin vmec
sudo git clone https://github.com/TuNM17421/vmec-meal-order.git /opt/vmec-meal-order
sudo cp .env /opt/vmec-meal-order/.env   # dùng lại .env đã chạy được
sudo chown -R vmec:vmec /opt/vmec-meal-order
sudo chmod 600 /opt/vmec-meal-order/.env

# 3. Build bằng user vmec
cd /opt/vmec-meal-order
sudo -u vmec npm ci
sudo -u vmec npx prisma migrate deploy
sudo -u vmec npm run build

# 4. Dịch vụ chạy nền và sao lưu hằng ngày
sudo cp deploy/vmec-meal.service deploy/vmec-meal-backup.service deploy/vmec-meal-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now vmec-meal vmec-meal-backup.timer
systemctl status vmec-meal --no-pager    # phải là active (running)
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/dang-nhap   # 200
```

- **Xem log:** `journalctl -u vmec-meal -f`.
- **Cập nhật bản mới:** `cd /opt/vmec-meal-order && sudo -u vmec ./deploy/update.sh <nhánh>` rồi `sudo systemctl restart vmec-meal`.
- **Sao lưu:** mỗi ngày 02:30 vào `/var/backups/vmec-meal/` (database dạng `pg_dump -Fc` và thư mục ảnh món), giữ 14 ngày. Chạy tay: `sudo /opt/vmec-meal-order/deploy/backup.sh`. Nên chép định kỳ ra ổ cứng ngoài được CNTT cho phép, không đẩy lên cloud.
- **Khôi phục:** `docker exec -i vmec-meal-db pg_restore -U meal -d meal_dev --clean --if-exists < /var/backups/vmec-meal/meal_dev-<ngày>.dump`, rồi `sudo systemctl restart vmec-meal`.
- **Cho máy tính bảng trong mạng nội bộ vào:** trong `.env` đặt `HOST=0.0.0.0` và `COOKIE_SECURE=false` (vì vào bằng http), chỉ mở cổng 3000 cho dải mạng nội bộ, ví dụ `sudo ufw allow from 10.0.0.0/8 to any port 3000 proto tcp`, rồi khởi động lại dịch vụ. Chỉ làm khi CNTT đồng ý; bản chính nên có HTTPS (named tunnel hoặc reverse proxy) và để `COOKIE_SECURE` mặc định.

## Chạy trên VPS (chỉ dữ liệu mock)

Dùng khi cần một địa chỉ HTTPS cố định, luôn bật, để demo và chạy thử quy trình. Hướng dẫn từng bước có lệnh kiểm tra cho agent hoặc người chạy từ laptop qua SSH: [`deploy/DEPLOY_VPS.md`](deploy/DEPLOY_VPS.md). **VPS chỉ được chứa dữ liệu mock**: tên dạng "Bệnh nhân A", PID, ngày sinh, giới tính đều là giá trị giả, ô chữ tự do (lưu ý kiêng, lý do, góp ý) không có tên hay số điện thoại. Không mang lên VPS bảng đối chiếu giữa giá trị thật và giá trị mock, không khôi phục bản sao lưu của máy trong viện lên VPS. Dữ liệu thật vẫn chỉ nằm trên máy trong viện cho tới khi CNTT duyệt.

Cần: VPS Ubuntu 24.04 (tối thiểu 2 vCPU, 2 GB RAM, 30 GB SSD, script tự thêm 2 GB swap khi RAM dưới 3 GB; nên chọn nhà cung cấp đặt máy ở Việt Nam), một tên miền có bản ghi A trỏ về IP của VPS, và SSH key.

```bash
# 1. Trên máy của bạn: chép SSH key lên VPS, thử đăng nhập bằng key
ssh-copy-id <user>@<ip-vps> && ssh <user>@<ip-vps>

# 2. Trên VPS: tường lửa (chỉ mở 22, 80, 443), tắt đăng nhập SSH bằng mật khẩu, tự cập nhật bản vá,
#    cài Docker, Node.js 22, Caddy và tạo user vmec
git clone https://github.com/TuNM17421/vmec-meal-order.git /tmp/vmec && sudo bash /tmp/vmec/deploy/vps-setup.sh

# 3. Mã nguồn và .env (tạo .env mới theo "Bước 4" ở trên, KHÔNG chép .env của máy trong viện)
sudo git clone https://github.com/TuNM17421/vmec-meal-order.git /opt/vmec-meal-order
cd /opt/vmec-meal-order
#    ... tạo .env theo Bước 4, rồi thêm:
#    PUBLIC_BASE_URL="https://<tên-miền>"     để QR in ra trỏ đúng địa chỉ
#    SEED_STAFF_PASSWORD=<mật khẩu dài, ngẫu nhiên>  vì trang mở ra Internet
sudo chown -R vmec:vmec /opt/vmec-meal-order && sudo chmod 600 .env

# 4. PostgreSQL, thư viện, bảng, dữ liệu mock, build
sudo docker compose up -d
sudo -u vmec npm ci
sudo -u vmec npx prisma migrate deploy
sudo -u vmec npm run db:seed && sudo -u vmec npm run db:seed:phieu
sudo -u vmec npm run build

# 5. Dịch vụ chạy nền, sao lưu hằng ngày, HTTPS
sudo cp deploy/vmec-meal.service deploy/vmec-meal-backup.service deploy/vmec-meal-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now vmec-meal vmec-meal-backup.timer
sudo sed "s/suatan.example.vn/<tên-miền>/" deploy/Caddyfile | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl reload caddy

# Kiểm tra
curl -s -o /dev/null -w "%{http_code}\n" https://<tên-miền>/login   # 200
sudo ufw status                                                          # chỉ 22, 80, 443
```

- Giữ `HOST=127.0.0.1` trong `.env`: chỉ Caddy nói chuyện với ứng dụng, cổng 3000 và 5432 không mở ra ngoài. Để `COOKIE_SECURE` mặc định vì đã có HTTPS.
- Đổi mật khẩu 4 tài khoản thử ngay sau khi seed, hoặc đặt `SEED_STAFF_PASSWORD` dài trước khi seed.
- Cập nhật bản mới và xem log: giống mục "Chạy hẳn trên máy Ubuntu" ở trên.
- Seed lại thực đơn tuần mới bằng `npm run db:seed` sẽ xóa hết dữ liệu mock cũ, không ảnh hưởng gì khác.

## Mở cho điện thoại thử qua Cloudflare Tunnel

Wifi trong viện cách ly thiết bị, nên điện thoại không vào thẳng được máy này. Khi thử với dữ liệu mock:

```bash
npm run build && npx next start -H 127.0.0.1 -p 3000
cloudflared tunnel --url http://localhost:3000      # in ra https://....trycloudflare.com
```

Địa chỉ quick tunnel đổi mỗi lần chạy và ai có địa chỉ cũng mở được, nên tắt ngay khi thử xong. Bản chính dùng named tunnel với tên miền cố định, chỉ làm sau khi CNTT duyệt.

## Cấu trúc

```
prisma/schema.prisma         mô hình dữ liệu
prisma/migrations/           migration, gồm các ràng buộc viết tay (index có điều kiện, CHECK, trigger)
prisma/seed.ts               dữ liệu mock
src/server/orders.ts         quy tắc phiếu: đặt, đổi, ra viện, đổi chế độ ăn, phòng chưa đặt, tổng hợp cho bếp, xác thực QR
src/server/menu.ts           thực đơn tuần, danh mục món, đọc và tạo file Excel
src/server/admissions.ts     nhập viện, cấp lại mã, danh sách phòng
src/server/auth.ts           đăng nhập, phiên, quyền theo vai trò
src/server/session.ts        cookie phiên và requireStaff() cho trang và server action
src/proxy.ts                 chưa đăng nhập thì chuyển sang /login
src/server/rounds.ts         lấy yêu cầu của PVP, bảng điều phối và phiếu in của bếp
src/server/feedback.ts       thu khay, đánh giá của người nhà, báo cáo tuần
src/server/admin.ts          tài khoản, phòng và mã QR, cấu hình bữa và danh mục
deploy/                      dịch vụ systemd, sao lưu, cập nhật
src/server/time.ts           giờ Việt Nam và giờ chốt
src/app/                     giao diện (Next.js App Router)
tests/                       bài kiểm thử Vitest
```

Kế hoạch các tuần tiếp theo: màn hình thực đơn và điều dưỡng (tuần 2), trang QR của bệnh nhân (tuần 3, đã xong), tablet PVP và bảng điều phối (tuần 4, đã xong), phản hồi, deploy systemd và kiểm thử trọn luồng (tuần 5, đã xong).
