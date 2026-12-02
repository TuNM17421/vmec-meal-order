-- Hồ sơ nhân viên: họ tên, mã nhân viên, số máy lẻ (đều không bắt buộc), khoa phụ trách, trình duyệt của phiên.
-- Chỉ thêm cột và bảng, không đổi dữ liệu cũ.
-- AlterTable
ALTER TABLE "staff_session" ADD COLUMN     "user_agent" TEXT;

-- AlterTable
ALTER TABLE "staff_user" ADD COLUMN     "employee_code" TEXT,
ADD COLUMN     "full_name" TEXT,
ADD COLUMN     "phone_ext" TEXT;

-- CreateTable
CREATE TABLE "staff_department" (
    "staff_id" INTEGER NOT NULL,
    "department_id" INTEGER NOT NULL,

    CONSTRAINT "staff_department_pkey" PRIMARY KEY ("staff_id","department_id")
);

-- CreateIndex
CREATE INDEX "staff_department_department_id_idx" ON "staff_department"("department_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_user_employee_code_key" ON "staff_user"("employee_code");

-- AddForeignKey
ALTER TABLE "staff_department" ADD CONSTRAINT "staff_department_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_department" ADD CONSTRAINT "staff_department_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "department"("id") ON DELETE CASCADE ON UPDATE CASCADE;

