-- CreateEnum
CREATE TYPE "Meal" AS ENUM ('SANG', 'TRUA', 'TOI');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('OPEN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LineKind" AS ENUM ('PATIENT', 'GUEST');

-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('QR', 'PVP', 'NURSE', 'KITCHEN', 'SYSTEM');

-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('KITCHEN', 'PVP', 'NURSE', 'ADMIN');

-- CreateEnum
CREATE TYPE "EatenLevel" AS ENUM ('ALL', 'HALF', 'LITTLE');

-- CreateTable
CREATE TABLE "department" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "floor" INTEGER NOT NULL,

    CONSTRAINT "department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "department_id" INTEGER NOT NULL,
    "qr_token" TEXT NOT NULL,

    CONSTRAINT "room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diet_code" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "diet_code_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "restriction_tag" (
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,

    CONSTRAINT "restriction_tag_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "admission" (
    "id" SERIAL NOT NULL,
    "room_id" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "diet_code" TEXT NOT NULL,
    "verify_code" TEXT NOT NULL,
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "admitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "discharged_at" TIMESTAMP(3),

    CONSTRAINT "admission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dish" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "guest_price" INTEGER NOT NULL,

    CONSTRAINT "dish_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "menu_item" (
    "id" SERIAL NOT NULL,
    "service_date" DATE NOT NULL,
    "meal" "Meal" NOT NULL,
    "dish_id" INTEGER NOT NULL,

    CONSTRAINT "menu_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meal_cutoff" (
    "meal" "Meal" NOT NULL,
    "day_offset" INTEGER NOT NULL,
    "time" TEXT NOT NULL,

    CONSTRAINT "meal_cutoff_pkey" PRIMARY KEY ("meal")
);

-- CreateTable
CREATE TABLE "meal_order" (
    "id" SERIAL NOT NULL,
    "admission_id" INTEGER NOT NULL,
    "room_id" INTEGER NOT NULL,
    "service_date" DATE NOT NULL,
    "meal" "Meal" NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "needs_review" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meal_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_line" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "kind" "LineKind" NOT NULL,
    "dish_id" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "note" TEXT,

    CONSTRAINT "order_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_event" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "channel" "Channel" NOT NULL,
    "actor_id" INTEGER,
    "reason" TEXT,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tray_feedback" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "eaten_level" "EatenLevel",
    "reason" TEXT,
    "rating" INTEGER,
    "comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tray_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_user" (
    "id" SERIAL NOT NULL,
    "username" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "role" "StaffRole" NOT NULL,
    "password_hash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "staff_user_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "department_name_key" ON "department"("name");

-- CreateIndex
CREATE UNIQUE INDEX "room_code_key" ON "room"("code");

-- CreateIndex
CREATE UNIQUE INDEX "room_qr_token_key" ON "room"("qr_token");

-- CreateIndex
CREATE INDEX "admission_room_id_idx" ON "admission"("room_id");

-- CreateIndex
CREATE UNIQUE INDEX "dish_name_key" ON "dish"("name");

-- CreateIndex
CREATE UNIQUE INDEX "menu_item_service_date_meal_dish_id_key" ON "menu_item"("service_date", "meal", "dish_id");

-- CreateIndex
CREATE INDEX "meal_order_service_date_meal_idx" ON "meal_order"("service_date", "meal");

-- CreateIndex
CREATE UNIQUE INDEX "meal_order_admission_id_service_date_meal_key" ON "meal_order"("admission_id", "service_date", "meal");

-- CreateIndex
CREATE INDEX "order_line_order_id_idx" ON "order_line"("order_id");

-- CreateIndex
CREATE INDEX "order_event_order_id_idx" ON "order_event"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "tray_feedback_order_id_key" ON "tray_feedback"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_username_key" ON "staff_user"("username");

-- AddForeignKey
ALTER TABLE "room" ADD CONSTRAINT "room_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission" ADD CONSTRAINT "admission_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission" ADD CONSTRAINT "admission_diet_code_fkey" FOREIGN KEY ("diet_code") REFERENCES "diet_code"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_item" ADD CONSTRAINT "menu_item_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dish"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_order" ADD CONSTRAINT "meal_order_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "admission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_order" ADD CONSTRAINT "meal_order_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_line" ADD CONSTRAINT "order_line_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "meal_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_line" ADD CONSTRAINT "order_line_dish_id_fkey" FOREIGN KEY ("dish_id") REFERENCES "dish"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_event" ADD CONSTRAINT "order_event_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "meal_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tray_feedback" ADD CONSTRAINT "tray_feedback_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "meal_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Ràng buộc nghiệp vụ không khai báo được trong schema.prisma

-- Mỗi phòng chỉ một lượt nằm viện đang mở.
CREATE UNIQUE INDEX "admission_one_open_per_room" ON "admission"("room_id") WHERE "discharged_at" IS NULL;

-- Mỗi phiếu đúng một dòng suất bệnh nhân.
CREATE UNIQUE INDEX "order_line_one_patient_per_order" ON "order_line"("order_id") WHERE "kind" = 'PATIENT';

-- Suất bệnh nhân luôn bằng 1, suất khách ít nhất 1.
ALTER TABLE "order_line" ADD CONSTRAINT "order_line_quantity_check"
  CHECK (("kind" = 'PATIENT' AND "quantity" = 1) OR ("kind" = 'GUEST' AND "quantity" >= 1));

-- Lịch sử phiếu chỉ được thêm.
CREATE FUNCTION "order_event_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'order_event is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "order_event_no_update" BEFORE UPDATE ON "order_event"
  FOR EACH ROW EXECUTE FUNCTION "order_event_append_only"();
