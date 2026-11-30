-- Họ tên người bệnh điều dưỡng nhập tay, lưu bản mã (xem src/server/encrypted-db.ts).
ALTER TABLE "admission" ADD COLUMN "full_name" TEXT;
