-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('NAM', 'NU');

-- AlterTable
ALTER TABLE "admission" ADD COLUMN     "birth_date" DATE,
ADD COLUMN     "gender" "Gender",
ADD COLUMN     "pid" TEXT;

-- CreateIndex
CREATE INDEX "admission_pid_idx" ON "admission"("pid");

-- Một PID chỉ có một lượt nằm viện đang mở.
CREATE UNIQUE INDEX "admission_one_open_per_pid" ON "admission"("pid") WHERE "discharged_at" IS NULL AND "pid" IS NOT NULL;
