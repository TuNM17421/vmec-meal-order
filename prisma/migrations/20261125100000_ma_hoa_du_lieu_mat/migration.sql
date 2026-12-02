-- Mã hóa dữ liệu mật (src/server/encrypted-db.ts).
-- Ngày sinh đổi sang TEXT để chứa bản mã; giá trị cũ thành chuỗi "YYYY-MM-DD" (chữ trần, app vẫn đọc được).
-- Chạy "npm run db:encrypt" ngay sau migration để mã hóa dữ liệu cũ và điền pid_hash.
ALTER TABLE "admission" ALTER COLUMN "birth_date" TYPE TEXT USING to_char("birth_date", 'YYYY-MM-DD');

-- Băm tra cứu PID thay cho PID chữ trần trong index.
ALTER TABLE "admission" ADD COLUMN "pid_hash" TEXT;
DROP INDEX IF EXISTS "admission_pid_idx";
DROP INDEX IF EXISTS "admission_one_open_per_pid";
CREATE INDEX "admission_pid_hash_idx" ON "admission"("pid_hash");
CREATE UNIQUE INDEX "admission_one_open_per_pid" ON "admission"("pid_hash") WHERE "discharged_at" IS NULL AND "pid_hash" IS NOT NULL;

-- Lịch sử phiếu vẫn chỉ được thêm. Ngoại lệ: xóa nét ký quá hạn (như cũ), và lệnh mã hóa dữ liệu cũ
-- (scripts/encrypt-existing.ts) bật cờ app.encrypt_maintenance trong giao dịch của nó để ghi bản mã đè chữ trần.
CREATE OR REPLACE FUNCTION "order_event_append_only"() RETURNS trigger AS $$
BEGIN
  IF OLD."signature" IS NOT NULL AND NEW."signature" IS NULL
     AND (to_jsonb(NEW) - 'signature') = (to_jsonb(OLD) - 'signature') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND current_setting('app.encrypt_maintenance', true) = 'on' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'order_event is append-only';
END;
$$ LANGUAGE plpgsql;
