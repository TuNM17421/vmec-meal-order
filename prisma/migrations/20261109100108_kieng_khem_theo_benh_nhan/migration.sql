-- AlterTable
ALTER TABLE "admission" ADD COLUMN     "restrictions" TEXT[] DEFAULT ARRAY[]::TEXT[];
