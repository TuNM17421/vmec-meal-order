-- AlterTable
ALTER TABLE "order_event" ADD COLUMN     "signature" TEXT,
ADD COLUMN     "signer" TEXT;


-- Lịch sử phiếu vẫn chỉ được thêm; ngoại lệ duy nhất: xóa nét ký quá hạn (signature thành NULL, mọi cột khác giữ nguyên).
CREATE OR REPLACE FUNCTION "order_event_append_only"() RETURNS trigger AS $$
BEGIN
  IF OLD."signature" IS NOT NULL AND NEW."signature" IS NULL
     AND (to_jsonb(NEW) - 'signature') = (to_jsonb(OLD) - 'signature') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'order_event is append-only';
END;
$$ LANGUAGE plpgsql;
