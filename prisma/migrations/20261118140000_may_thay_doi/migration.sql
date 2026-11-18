-- Ghi máy nào gây ra thay đổi (cookie "may", đặt bằng SET LOCAL app.device trong giao dịch, xem server/db.ts),
-- để màn hình không báo "Có thay đổi mới từ máy khác" cho chính thay đổi của mình. Không có mã máy (job, seed) thì NULL.
ALTER TABLE "live_change" ADD COLUMN "device" TEXT;

CREATE OR REPLACE FUNCTION live_bump_room(p_room INT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d INT;
DECLARE m TEXT := NULLIF(current_setting('app.device', true), '');
BEGIN
  IF p_room IS NULL THEN
    INSERT INTO "live_change" ("scope", "device") VALUES ('tat-ca', m);
    RETURN;
  END IF;
  SELECT "department_id" INTO d FROM "room" WHERE "id" = p_room;
  INSERT INTO "live_change" ("scope", "device") VALUES ('phong:' || p_room, m), ('khoa:' || COALESCE(d::text, '?'), m), ('tat-ca', m);
END $$;

CREATE OR REPLACE FUNCTION live_on_shared() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m TEXT := NULLIF(current_setting('app.device', true), '');
BEGIN
  INSERT INTO "live_change" ("scope", "device") VALUES ('chung', m), ('tat-ca', m);
  RETURN NULL;
END $$;
