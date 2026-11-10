/*
  Warnings:

  - You are about to drop the column `comment` on the `tray_feedback` table. All the data in the column will be lost.
  - You are about to drop the column `created_at` on the `tray_feedback` table. All the data in the column will be lost.
  - You are about to drop the column `rating` on the `tray_feedback` table. All the data in the column will be lost.
  - You are about to drop the column `reason` on the `tray_feedback` table. All the data in the column will be lost.
  - Made the column `eaten_level` on table `tray_feedback` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "meal_cutoff" ADD COLUMN     "next_day_offset" INTEGER,
ADD COLUMN     "next_from" DATE,
ADD COLUMN     "next_time" TEXT,
ADD COLUMN     "usual_max" INTEGER NOT NULL DEFAULT 4;

-- AlterTable
ALTER TABLE "room" ADD COLUMN     "qr_printed_at" TIMESTAMP(3);

-- Chưa có màn nào ghi bảng này; bỏ các dòng chưa có mức ăn trước khi bắt buộc cột.
DELETE FROM "tray_feedback" WHERE "eaten_level" IS NULL;

-- AlterTable
ALTER TABLE "tray_feedback" DROP COLUMN "comment",
DROP COLUMN "created_at",
DROP COLUMN "rating",
DROP COLUMN "reason",
ADD COLUMN     "collected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "collected_by_id" INTEGER,
ADD COLUMN     "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
ALTER COLUMN "eaten_level" SET NOT NULL;

-- CreateTable
CREATE TABLE "meal_rating" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "stars" INTEGER NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meal_rating_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "meal_rating_order_id_key" ON "meal_rating"("order_id");

-- AddForeignKey
ALTER TABLE "meal_rating" ADD CONSTRAINT "meal_rating_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "meal_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Viết tay: số món thường lệ hiện tại (sáng 3, trưa 4, tối 4).
UPDATE "meal_cutoff" SET "usual_max" = 3 WHERE "meal" = 'SANG';

-- Viết tay: số sao từ 1 tới 5; giờ chốt mới phải đủ cả 3 trường hoặc không có trường nào.
ALTER TABLE "meal_rating" ADD CONSTRAINT "meal_rating_stars_check" CHECK ("stars" BETWEEN 1 AND 5);
ALTER TABLE "meal_cutoff" ADD CONSTRAINT "meal_cutoff_next_check"
  CHECK (("next_day_offset" IS NULL) = ("next_time" IS NULL) AND ("next_time" IS NULL) = ("next_from" IS NULL));
