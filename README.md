# vmec-meal-order

Hệ thống đặt suất ăn cho bệnh nhân nội trú của phòng Bếp. Bệnh nhân hoặc người nhà quét QR tại phòng để đặt món cho 3 bữa và đặt thêm suất khách. Nhân viên phục vụ phòng (PVP) lên tận những phòng chưa đặt để hỏi. Bếp nấu theo bảng tổng hợp.

> **Giai đoạn 1 chỉ dùng dữ liệu mock** ("Bệnh nhân A", "Bệnh nhân B"…). Không nhập tên, PID, ngày sinh hay chẩn đoán thật vào hệ thống này cho tới khi CNTT duyệt.

## Quy tắc cốt lõi

- Mỗi lượt nằm viện, mỗi ngày, mỗi bữa có **đúng một phiếu**. Ràng buộc này nằm trong PostgreSQL (`meal_order` duy nhất theo `admission_id, service_date, meal`). Đặt lần đầu là tạo phiếu, mọi lần đổi sau đó là sửa chính phiếu đó.
- Mỗi phiếu có đúng 1 suất bệnh nhân (đã gồm viện phí) và 0 hoặc nhiều suất khách (tính vào viện phí khi ra viện). Trên 10 suất khách trong một bữa thì phải xác nhận lại.
- Sửa phiếu dùng khóa lạc quan (`version`): nếu người khác vừa sửa, lần lưu bị từ chối và trả về bản mới nhất.
- Qua giờ chốt thì phiếu bị khóa. Chỉ điều dưỡng hoặc bếp được sửa sau giờ chốt, và phải ghi lý do.
- Ra viện KHÔNG tự hủy phiếu (chưa nối Orion Health). Người bệnh hoặc người nhà phải nhắc hủy; khi đó các phiếu chưa qua giờ chốt được hủy và ghi lý do. Không nhắc thì phiếu vẫn nấu và tính vào viện phí. Phiếu đã chốt luôn giữ nguyên.
- Phòng chưa đặt không có suất mặc định: PVP lên tận phòng hỏi.
- Mọi thay đổi được ghi vào `order_event`. Bảng này chỉ cho thêm, không cho sửa.

Toàn bộ quy tắc nằm trong `src/server/orders.ts`, có bài kiểm thử ở `tests/orders.test.ts`.

## Cài đặt trên Ubuntu

Yêu cầu: Node.js 22 trở lên, Docker (để chạy PostgreSQL 16). Mọi dữ liệu nằm trên máy này.

```bash
# 1. Mã nguồn
git clone https://github.com/TuNM17421/vmec-meal-order.git
cd vmec-meal-order
cp .env.example .env                                # đổi DOI_MAT_KHAU ở cả 3 chỗ thành cùng một mật khẩu
npm ci
npx next telemetry disable                          # không gửi thống kê ra ngoài

# 2. PostgreSQL bằng Docker: chỉ nghe trên 127.0.0.1, tạo sẵn meal_dev và meal_test
docker compose up -d
docker compose ps                                   # đợi cột STATUS báo (healthy)

# 3. Cơ sở dữ liệu và dữ liệu mock
npm run db:migrate
npm run db:seed
npm run db:seed:phieu                               # thêm phiếu mẫu cho hôm nay và ngày mai

# 4. Chạy
npm run dev                                         # mở http://localhost:3000
```

Dữ liệu PostgreSQL nằm trong Docker volume `vmec-meal-order_pgdata` trên máy này. `docker compose stop` tắt database và giữ dữ liệu; `docker compose down -v` xóa hẳn dữ liệu. Nếu cổng 5432 đã bận (ví dụ máy có sẵn PostgreSQL), đặt `POSTGRES_PORT=5433` trong `.env` và sửa cổng trong 2 URL cho khớp.

Không dùng Docker thì cài PostgreSQL 16 trực tiếp (`sudo apt install postgresql`), tạo user `meal` và 2 database `meal_dev`, `meal_test`.

`npm run db:seed` xóa sạch dữ liệu rồi sinh lại: 3 khoa, 60 phòng, 50 lượt nằm viện, 13 món, 2 tuần thực đơn bắt đầu từ thứ Hai tuần này, 4 tài khoản thử (`bep`, `pvp`, `dieuduong`, `admin`, mật khẩu lấy từ `SEED_STAFF_PASSWORD`). Giờ chốt mock: sáng chốt 20:00 hôm trước, trưa 09:00, tối 14:00.

## Màn hình đã có (tuần 2)

Đăng nhập tại `/dang-nhap` bằng tài khoản thử. Sai mật khẩu 5 lần thì tài khoản khóa 15 phút; phiên đăng nhập hết hạn sau 12 giờ.

| Trang | Ai vào được | Việc |
| --- | --- | --- |
| `/` | Mọi nhân viên | Số phòng đã đặt và số suất hôm nay |
| `/bep/thuc-don` | Bếp, admin | Thực đơn từng tuần: thêm, bỏ món; chép tuần trước; đăng từ Excel theo 3 bước (tải file, kiểm tra xem trước, đăng) |
| `/bep/mon` | Bếp, admin | Danh mục món và giá suất khách |
| `/dieu-duong` | Điều dưỡng, admin | Danh sách phòng bên trái, chi tiết bên phải: nhận bệnh nhân, chế độ ăn, kiêng khem, cấp lại mã, sửa phiếu (sau giờ chốt phải ghi lý do), chuyển phòng, hủy giúp từng bữa khi người bệnh nhờ, ra viện |

### Trang QR của người bệnh và người nhà (tuần 3)

Mỗi phòng có một mã QR cố định dẫn tới `/phong/<mã>`. Điều dưỡng in tờ A5 dán phòng ở `/dieu-duong/in-qr` (hoặc nút "In tờ QR dán phòng" trên màn mã đặt món). Người nhà quét QR, nhập mã 4 số điều dưỡng đưa, rồi:

- xem 3 bữa của hôm nay và 3 ngày tới, đặt hoặc sửa trước giờ chốt, "đặt giống hôm nay" cho ngày mai;
- chọn món suất bệnh nhân (món không hợp chế độ ăn bị khóa), lưu ý cho bếp, suất khách có giá (trên 10 suất phải xác nhận);
- nếu PVP hoặc điều dưỡng vừa sửa cùng phiếu, màn hình hiện chỗ khác nhau để chọn giữ bản nào;
- tự hủy các bữa chưa chốt khi sắp ra viện, hoàn tác được tới giờ chốt;
- xem thực đơn 7 ngày tới, có giá suất khách.

Phiên của người nhà lưu ở bảng `patient_session` (cookie chỉ giữ token ngẫu nhiên, chỉ gửi kèm trang của đúng phòng). Phiên mất hiệu lực khi điều dưỡng cấp mã mới, khi ra viện hoặc chuyển phòng, hoặc sau 7 ngày. Nhập sai mã 5 lần thì khóa 15 phút. Mã QR được vẽ ngay trên máy chủ, không gọi dịch vụ ngoài. Khi đã có tên miền cố định, đặt `PUBLIC_BASE_URL` để QR in ra luôn trỏ đúng địa chỉ.

Quy tắc thực đơn: bữa đã qua giờ chốt thì khóa; bỏ món đang có phiếu chọn thì các phiếu đó được đánh dấu để chọn lại; thường lệ sáng 3, trưa 4, tối 4 món (vượt chỉ cảnh báo); file Excel có một dòng lỗi thì không áp dụng dòng nào. Bữa nào có trong file được thay bằng đúng danh sách trong file, bữa không có trong file giữ nguyên.

Màn hình điều dưỡng chỉ nhận nhãn dạng "Bệnh nhân A" (chữ in hoa A–Z, tối đa 3 chữ). Máy chủ từ chối mọi nhãn khác để không ai lỡ nhập tên thật.

### Máy tính bảng PVP và bảng điều phối của bếp (tuần 4)

Phục vụ phòng (tài khoản `pvp`):

- `/pvp`: tổng quan khoa, mỗi phòng một ô theo bữa (đã đặt, chưa đặt, cần chọn lại), tự làm mới;
- `/pvp/di-buong`: đi từng phòng, chọn món cho 3 bữa, lưu ý kiêng, suất khách, "sao chép đơn hôm nay", lưu xong tự sang phòng kế tiếp. Bữa đã chốt bị từ chối riêng, các bữa khác vẫn lưu;
- phiếu bị bếp rút món hoặc đổi chế độ ăn hiện cảnh báo để chọn lại;
- mất Wi-Fi thì phiếu được giữ trên máy (localStorage) và tự gửi khi có mạng lại; nếu người khác vừa sửa cùng phiếu thì báo để tải lại.

Bếp (tài khoản `bep`), `/bep/dieu-phoi`: đếm ngược giờ chốt, tổng suất theo món và theo chế độ ăn, lưu ý kiêng của từng phòng, phòng chưa đặt, các phiếu đổi sau giờ chốt (kèm lý do). Nút in phiếu tích món dán khay (`?loai=phieu`) và bảng kê suất khách để tính viện phí (`?loai=khach`).

## Lệnh thường dùng

| Lệnh | Việc |
| --- | --- |
| `npm run dev` | Chạy bản phát triển |
| `npm test` | Chạy bài kiểm thử (dùng `TEST_DATABASE_URL`, sẽ xóa dữ liệu trong đó) |
| `npm run typecheck` | Sinh kiểu cho route rồi kiểm tra kiểu TypeScript |
| `npm run lint` | ESLint |
| `npm run db:migrate` | Tạo hoặc áp dụng migration khi sửa `prisma/schema.prisma` |
| `npm run db:seed` | Sinh lại dữ liệu mock |
| `npm run db:seed:phieu` | Thêm phiếu mock hôm nay và ngày mai cho 12 bệnh nhân đầu (chạy sau `db:seed`) |
| `npm run db:studio` | Xem dữ liệu trong trình duyệt |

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
src/proxy.ts                 chưa đăng nhập thì chuyển sang /dang-nhap
src/server/rounds.ts         đi buồng của PVP, bảng điều phối và phiếu in của bếp
src/server/time.ts           giờ Việt Nam và giờ chốt
src/app/                     giao diện (Next.js App Router)
tests/                       bài kiểm thử Vitest
```

Kế hoạch các tuần tiếp theo: màn hình thực đơn và điều dưỡng (tuần 2), trang QR của bệnh nhân (tuần 3, đã xong), tablet PVP và bảng điều phối (tuần 4, đã xong), phản hồi, deploy systemd và kiểm thử trọn luồng (tuần 5).
