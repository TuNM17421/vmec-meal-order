-- Bắt buộc đổi mật khẩu tạm, đăng nhập gần nhất, ngừng dùng phòng, chế độ ăn, mục kiêng.
ALTER TABLE "staff_user" ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "staff_user" ADD COLUMN "last_login_at" TIMESTAMP(3);
ALTER TABLE "room" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "diet_code" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "restriction_tag" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
-- Đăng nhập gần nhất: lấy từ phiên còn lưu (phiên đã đăng xuất không còn).
UPDATE "staff_user" u SET "last_login_at" = s.last FROM (SELECT "staff_id", MAX("created_at") AS last FROM "staff_session" GROUP BY "staff_id") s WHERE s."staff_id" = u."id";
