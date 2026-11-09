-- AlterTable
ALTER TABLE "admission" ADD COLUMN     "code_issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "planned_discharge_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "dish" ADD COLUMN     "diets" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "photo_version" INTEGER;
