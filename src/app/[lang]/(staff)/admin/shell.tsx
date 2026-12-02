import type { ReactNode } from "react";
import { StaffBar } from "@/app/[lang]/_components/staff-bar";
import { NoticeArea } from "@/app/[lang]/_components/action-form";

/**
 * Khung chung của khu quản trị (AD01 đến AD03): thanh trên, nội dung, khung bên phải nếu có.
 * back: trang con (chi tiết tài khoản) có nút ‹ quay lại thay cho menu.
 * Chuyển giữa Tài khoản, Phòng và mã QR, Cấu hình nằm ở thanh điều hướng trái chung (NV-04).
 */
export async function AdminShell({ children, aside, back }: { children: ReactNode; aside?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <NoticeArea>
      <div className="print:hidden">
        <StaffBar area="admin" back={back} />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <main className="flex min-w-0 flex-1 flex-col gap-3.5 px-4 py-5 md:px-7 print:p-0">{children}</main>
        {aside}
      </div>
    </NoticeArea>
  );
}
