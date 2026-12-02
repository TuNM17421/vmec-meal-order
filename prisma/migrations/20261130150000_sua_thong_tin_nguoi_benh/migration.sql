-- Sửa thông tin người bệnh nhập sai (chưa nối OH): mỗi lượt nằm viện được sửa một lần; quản trị mở thêm từng lần.
-- Chỉ thêm cột, lượt đang nằm có sẵn một lần sửa.
ALTER TABLE "admission" ADD COLUMN "info_edits_left" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "admission" ADD COLUMN "info_edited_at" TIMESTAMP(3);
ALTER TABLE "admission" ADD COLUMN "info_edited_by_id" INTEGER;
