import Link from "next/link";
import type { ReactNode } from "react";
import { StaffBar } from "@/app/_components/staff-bar";
import { NoticeArea } from "@/app/_components/action-form";
import { Icon, type IconName } from "@/app/_components/icons";

const NAV: { href: string; label: string; icon: IconName; key: string }[] = [
  { href: "/quan-tri/tai-khoan", label: "Tài khoản", icon: "user", key: "tai-khoan" },
  { href: "/quan-tri/phong", label: "Khoa, phòng, mã QR", icon: "grid", key: "phong" },
  { href: "/quan-tri/cau-hinh", label: "Cấu hình", icon: "clock", key: "cau-hinh" },
];

/** Khung chung của khu quản trị (AD01 đến AD03): thanh trên, menu trái, nội dung. */
export async function AdminShell({ active, children, aside }: { active: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <NoticeArea>
      <div className="print:hidden">
        <StaffBar area="admin" />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row">
        <nav aria-label="Quản trị" className="flex flex-none gap-1 overflow-x-auto border-b border-line bg-surface px-3 py-3 lg:w-[240px] lg:flex-col lg:border-r lg:border-b-0 lg:py-5 print:hidden">
          {NAV.map((n) => (
            <Link
              key={n.key}
              href={n.href}
              aria-current={n.key === active ? "page" : undefined}
              className={`flex min-h-12 shrink-0 items-center gap-3 rounded-xl px-3 whitespace-nowrap text-[15px] font-medium no-underline ${
                n.key === active ? "bg-primary-soft text-primary-hover" : "text-ink hover:bg-soft"
              }`}
            >
              <Icon name={n.icon} size={22} />
              {n.label}
            </Link>
          ))}
        </nav>
        <main className="flex min-w-0 flex-1 flex-col gap-3.5 px-4 py-5 md:px-7 print:p-0">{children}</main>
        {aside}
      </div>
    </NoticeArea>
  );
}
