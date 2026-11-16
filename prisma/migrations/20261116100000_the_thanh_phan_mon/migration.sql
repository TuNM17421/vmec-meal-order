-- AlterTable
ALTER TABLE "dish" ADD COLUMN     "traits" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "traits_set" BOOLEAN NOT NULL DEFAULT false;

