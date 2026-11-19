-- AlterTable
ALTER TABLE "restriction_tag" ADD COLUMN     "patient_selectable" BOOLEAN NOT NULL DEFAULT false;

-- Người nhà chỉ tự chọn mục y tế, tôn giáo (BN-03). Thêm "Dị ứng" (kèm ghi chú dị ứng gì).
UPDATE "restriction_tag" SET "patient_selectable" = true WHERE "code" IN ('KIENG_HAI_SAN', 'CHAY', 'HALAL');
INSERT INTO "restriction_tag" ("code", "label", "active", "patient_selectable") VALUES ('DI_UNG', 'Dị ứng', true, true) ON CONFLICT ("code") DO UPDATE SET "patient_selectable" = true;
