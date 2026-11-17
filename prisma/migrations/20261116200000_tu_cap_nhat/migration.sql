-- Tự cập nhật màn hình khi dữ liệu đổi ở máy khác.
-- Mỗi thay đổi ghi một dòng vào live_change với phạm vi bị ảnh hưởng: "phong:<id>", "khoa:<id>",
-- "chung" (thực đơn, món, giờ chốt, danh mục, phòng, khoa) và "tat-ca" (mọi thay đổi, cho bếp).
-- Màn hình hỏi id lớn nhất của phạm vi mình theo dõi; id đổi thì tải lại dữ liệu.
-- Chỉ chèn thêm dòng (không cập nhật một dòng chung) nên các giao dịch song song không khóa nhau.

CREATE TABLE "live_change" (
    "id" BIGSERIAL NOT NULL,
    "scope" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "live_change_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "live_change_scope_id_idx" ON "live_change"("scope", "id");

-- Ghi thay đổi cho một phòng: phòng đó, khoa của phòng, và tat-ca.
CREATE FUNCTION live_bump_room(p_room INT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d INT;
BEGIN
  IF p_room IS NULL THEN
    INSERT INTO "live_change" ("scope") VALUES ('tat-ca');
    RETURN;
  END IF;
  SELECT "department_id" INTO d FROM "room" WHERE "id" = p_room;
  INSERT INTO "live_change" ("scope") VALUES ('phong:' || p_room), ('khoa:' || COALESCE(d::text, '?')), ('tat-ca');
END $$;

-- Bảng gắn trực tiếp với phòng: lượt nằm viện, phiếu. Chuyển phòng thì báo cả phòng cũ và phòng mới.
CREATE FUNCTION live_on_room_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM live_bump_room(OLD."room_id");
  ELSE
    PERFORM live_bump_room(NEW."room_id");
    IF TG_OP = 'UPDATE' AND OLD."room_id" IS DISTINCT FROM NEW."room_id" THEN
      PERFORM live_bump_room(OLD."room_id");
    END IF;
  END IF;
  RETURN NULL;
END $$;

-- Bảng con của phiếu: dòng món, lịch sử, thu khay, đánh giá.
CREATE FUNCTION live_on_order_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r INT;
BEGIN
  SELECT "room_id" INTO r FROM "meal_order" WHERE "id" = (CASE WHEN TG_OP = 'DELETE' THEN OLD."order_id" ELSE NEW."order_id" END);
  PERFORM live_bump_room(r);
  RETURN NULL;
END $$;

-- Dữ liệu dùng chung mọi khoa: một dòng cho mỗi câu lệnh là đủ.
CREATE FUNCTION live_on_shared() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "live_change" ("scope") VALUES ('chung'), ('tat-ca');
  RETURN NULL;
END $$;

CREATE TRIGGER live_admission AFTER INSERT OR UPDATE OR DELETE ON "admission" FOR EACH ROW EXECUTE FUNCTION live_on_room_row();
CREATE TRIGGER live_meal_order AFTER INSERT OR UPDATE OR DELETE ON "meal_order" FOR EACH ROW EXECUTE FUNCTION live_on_room_row();
CREATE TRIGGER live_order_line AFTER INSERT OR UPDATE OR DELETE ON "order_line" FOR EACH ROW EXECUTE FUNCTION live_on_order_row();
CREATE TRIGGER live_tray_feedback AFTER INSERT OR UPDATE OR DELETE ON "tray_feedback" FOR EACH ROW EXECUTE FUNCTION live_on_order_row();
CREATE TRIGGER live_meal_rating AFTER INSERT OR UPDATE OR DELETE ON "meal_rating" FOR EACH ROW EXECUTE FUNCTION live_on_order_row();

CREATE TRIGGER live_menu_item AFTER INSERT OR UPDATE OR DELETE ON "menu_item" FOR EACH STATEMENT EXECUTE FUNCTION live_on_shared();
CREATE TRIGGER live_dish AFTER INSERT OR UPDATE OR DELETE ON "dish" FOR EACH STATEMENT EXECUTE FUNCTION live_on_shared();
CREATE TRIGGER live_meal_cutoff AFTER INSERT OR UPDATE OR DELETE ON "meal_cutoff" FOR EACH STATEMENT EXECUTE FUNCTION live_on_shared();
CREATE TRIGGER live_diet_code AFTER INSERT OR UPDATE OR DELETE ON "diet_code" FOR EACH STATEMENT EXECUTE FUNCTION live_on_shared();
CREATE TRIGGER live_restriction_tag AFTER INSERT OR UPDATE OR DELETE ON "restriction_tag" FOR EACH STATEMENT EXECUTE FUNCTION live_on_shared();
CREATE TRIGGER live_room AFTER INSERT OR UPDATE OR DELETE ON "room" FOR EACH STATEMENT EXECUTE FUNCTION live_on_shared();
CREATE TRIGGER live_department AFTER INSERT OR UPDATE OR DELETE ON "department" FOR EACH STATEMENT EXECUTE FUNCTION live_on_shared();
