-- CreateEnum
CREATE TYPE "FeedbackKind" AS ENUM ('BUG', 'SURVEY');

-- CreateEnum
CREATE TYPE "FeedbackStatus" AS ENUM ('NEW', 'SEEN', 'DONE');

-- AlterTable
ALTER TABLE "admission" ADD COLUMN     "survey_next_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "staff_user" ADD COLUMN     "survey_next_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "app_feedback" (
    "id" SERIAL NOT NULL,
    "kind" "FeedbackKind" NOT NULL,
    "role" TEXT NOT NULL,
    "staff_user_id" INTEGER,
    "admission_id" INTEGER,
    "room_code" TEXT,
    "stars" INTEGER,
    "choice" TEXT,
    "comment" TEXT,
    "page" TEXT,
    "device" TEXT,
    "status" "FeedbackStatus" NOT NULL DEFAULT 'NEW',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "app_feedback_kind_created_at_idx" ON "app_feedback"("kind", "created_at");

-- AddForeignKey
ALTER TABLE "app_feedback" ADD CONSTRAINT "app_feedback_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "staff_user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_feedback" ADD CONSTRAINT "app_feedback_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "admission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

