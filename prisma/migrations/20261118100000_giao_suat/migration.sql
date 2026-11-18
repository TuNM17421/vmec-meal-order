-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('DELIVERED', 'NOT_DELIVERED');

-- AlterTable
ALTER TABLE "meal_order" ADD COLUMN     "delivered_at" TIMESTAMP(3),
ADD COLUMN     "delivered_by_id" INTEGER,
ADD COLUMN     "delivery_note" TEXT,
ADD COLUMN     "delivery_reason" TEXT,
ADD COLUMN     "delivery_status" "DeliveryStatus";
