-- CreateEnum
CREATE TYPE "MenuTrack" AS ENUM ('CHUNG', 'O_CU');

-- DropIndex
DROP INDEX "menu_item_service_date_meal_dish_id_key";

-- AlterTable
ALTER TABLE "department" ADD COLUMN     "menu_track" "MenuTrack" NOT NULL DEFAULT 'CHUNG';

-- AlterTable
ALTER TABLE "dish" ADD COLUMN     "mam_track" "MenuTrack",
ADD COLUMN     "standing_meals" "Meal"[] DEFAULT ARRAY[]::"Meal"[],
ALTER COLUMN "guest_price" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "meal_cutoff" ADD COLUMN     "guest_price" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "menu_item" ADD COLUMN     "track" "MenuTrack" NOT NULL DEFAULT 'CHUNG';

-- AlterTable
ALTER TABLE "order_line" ADD COLUMN     "choices" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE UNIQUE INDEX "dish_mam_track_key" ON "dish"("mam_track");

-- CreateIndex
CREATE UNIQUE INDEX "menu_item_service_date_meal_track_dish_id_key" ON "menu_item"("service_date", "meal", "track", "dish_id");


-- Dữ liệu: hai món "Mâm cơm" (một cho mỗi loại thực đơn), giá suất khách theo bữa,
-- số thành phần mâm thường lệ, và khoa ăn thực đơn ở cữ.
INSERT INTO "dish" ("name", "category", "guest_price", "mam_track")
VALUES ('Mâm cơm', 'Mâm cơm', 0, 'CHUNG'), ('Mâm cơm ở cữ', 'Mâm cơm', 0, 'O_CU')
ON CONFLICT ("name") DO UPDATE SET "mam_track" = EXCLUDED."mam_track";

UPDATE "meal_cutoff" SET "guest_price" = 60000 WHERE "meal" = 'SANG';
UPDATE "meal_cutoff" SET "guest_price" = 120000, "usual_max" = 6 WHERE "meal" IN ('TRUA', 'TOI');

UPDATE "department" SET "menu_track" = 'O_CU' WHERE "name" IN ('Nội trú sản', 'Phòng sinh');
