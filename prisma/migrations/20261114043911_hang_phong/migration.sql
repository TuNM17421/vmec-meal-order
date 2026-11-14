-- CreateEnum
CREATE TYPE "RoomTier" AS ENUM ('THUONG', 'VVIP', 'TONG_THONG');

-- AlterTable
ALTER TABLE "room" ADD COLUMN     "tier" "RoomTier" NOT NULL DEFAULT 'THUONG';
