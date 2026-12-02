# Mã hóa dữ liệu mật trong DB

Các trường dưới đây được mã hóa trước khi ghi vào PostgreSQL. Ai đọc được DB hoặc file sao lưu mà không có khóa thì chỉ thấy chuỗi `enc1:…`.

| Bảng.cột | Vì sao mật |
| --- | --- |
| `admission.pid` | PID thật của người bệnh, điều dưỡng nhập tay |
| `admission.full_name` | Họ tên thật của người bệnh, điều dưỡng nhập tay khi nhận vào phòng |
| `admission.birth_date` | Ngày sinh thật (lưu chuỗi `YYYY-MM-DD` đã mã hóa) |
| `admission.verify_code` | Mã 4 số vào trang đặt món: vừa là "mật khẩu" của phòng, vừa thường là 4 số cuối PID |
| `order_event.signature` | Nét chữ ký của người nhà khi đặt suất khách |
| `order_event.reason` | Lý do gõ tay (sửa phiếu sau giờ chốt, giao không được kèm ghi chú) |
| `order_event.before`, `after` | Chỉ các khóa `note` bên trong (ảnh chụp ghi chú của phiếu) |
| `order_line.note` | Ghi chú món gõ tự do (dị ứng, bệnh tình…) |
| `meal_order.delivery_note` | Ghi chú của PVP khi giao không được |
| `meal_rating.comment` | Nhận xét của người bệnh, người nhà |
| `app_feedback.comment` | Nội dung góp ý, báo lỗi gõ tự do |

Không mã hóa: giới tính (Nam/Nữ, tách khỏi PID không nhận ra ai), nhãn "Bệnh nhân A" (máy chủ chặn tên thật, họ tên nằm riêng ở `full_name`), mật khẩu và token phiên (đã băm một chiều), mã QR phòng (in dán cửa), nhật ký `audit_log` (không ghi PID hay ghi chú).

## Cách hoạt động

- **Thuật toán:** AES-256-GCM, mỗi giá trị một IV ngẫu nhiên 12 byte; GCM phát hiện bản mã bị sửa. Code: `src/server/field-crypto.ts`.
- **Tự động:** Prisma extension `src/server/encrypted-db.ts` mã hóa khi ghi, giải mã khi đọc (cả include lồng nhau). Code nghiệp vụ vẫn làm việc với chữ trần. Thêm trường mật mới: thêm tên trường vào `ENCRYPTED_FIELDS`.
- **Tìm theo PID:** bản mã mỗi lần một khác nên không tìm trong SQL được. Cột `pid_hash` là HMAC-SHA256 của PID (khóa con riêng), dùng để tìm đúng PID và cho index "mỗi PID một lượt đang nằm viện". Ô gợi ý theo vài số đầu PID giải mã trong máy chủ rồi lọc.
- **Không dùng được:** `where: { pid: "…" }`, `contains` trên ghi chú, hay `$queryRaw` đọc các cột này. Extension báo lỗi nếu lỡ tìm theo trường mật.

## Khóa

- Biến môi trường `DATA_ENCRYPTION_KEY`: 32 byte ngẫu nhiên dạng base64 (`openssl rand -base64 32`), nằm trong `.env` (quyền 600) trên máy chạy app. Không commit, không gửi qua chat.
- Từ khóa gốc tách 2 khóa con bằng HKDF: một để mã hóa, một để băm PID.
- **Mất khóa là mất dữ liệu mật**, kể cả trong file sao lưu. Chủ dự án cất một bản khóa ở nơi khác máy chủ (trình quản lý mật khẩu, két), không để chung chỗ với file dump.
- **Không đổi khóa** trên máy đang có dữ liệu: dữ liệu cũ sẽ không giải mã được (màn hình hiện chuỗi `enc1:…`, log ghi "Không giải mã được dữ liệu"). Muốn xoay khóa cần một lệnh giải mã bằng khóa cũ rồi mã hóa lại, chưa có.
- Bài kiểm thử dùng khóa cố định toàn số 0 (`vitest.config.mts`), không dùng ở máy thật.

## Dữ liệu cũ

Migration `20261125100000_ma_hoa_du_lieu_mat` đổi `birth_date` sang TEXT, thêm `pid_hash`, chuyển index PID sang `pid_hash`. Dữ liệu cũ vẫn là chữ trần cho tới khi chạy:

```bash
npm run db:encrypt
```

Lệnh mã hóa mọi giá trị còn chữ trần và điền `pid_hash`, chạy lại không đổi gì. `deploy/update.sh` tự chạy lệnh này sau migration. Trong lúc chưa chạy, app vẫn đọc được chữ trần, chỉ có kiểm tra trùng PID bỏ sót lượt cũ chưa có `pid_hash`.
