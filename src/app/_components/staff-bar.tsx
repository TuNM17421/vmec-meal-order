import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { requireStaff } from "@/server/session";
import { canAccess, type Area } from "@/server/auth";
import { vnTime } from "@/server/time";
import { logout } from "@/app/dang-nhap/actions";
import { Icon, type IconName } from "./icons";
import { SyncStatus } from "./sync-status";

const LINKS: { href: string; label: string; area: Area; icon: IconName }[] = [
  { href: "/", label: "Trang chủ", area: "any", icon: "grid" },
  { href: "/dieu-duong", label: "Danh sách phòng", area: "nurse", icon: "bed" },
  { href: "/pvp", label: "Tổng quan khoa", area: "pvp", icon: "grid" },
  { href: "/pvp/di-buong", label: "Đi buồng", area: "pvp", icon: "bed" },
  { href: "/pvp/thu-khay", label: "Thu khay", area: "pvp", icon: "check" },
  { href: "/bep/dieu-phoi", label: "Bảng điều phối", area: "kitchen", icon: "clock" },
  { href: "/bep/thuc-don", label: "Thực đơn tuần", area: "kitchen", icon: "list" },
  { href: "/bep/thuc-don/dang", label: "Đăng thực đơn từ Excel", area: "kitchen", icon: "upload" },
  { href: "/bep/mon", label: "Danh mục món", area: "kitchen", icon: "file" },
  { href: "/bep/thu-khay", label: "Thu khay và phản hồi", area: "kitchen", icon: "check" },
  { href: "/quan-tri/tai-khoan", label: "Quản trị", area: "admin", icon: "key" },
];

export const ROLE_LABEL = { KITCHEN: "Bếp", PVP: "Phục vụ phòng", NURSE: "Điều dưỡng", ADMIN: "Quản trị" } as const;

/** Chữ viết tắt trong vòng tròn: "ĐD 07" → "ĐD", "Nguyễn An" → "NA". */
function initials(name: string): string {
  const words = name.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean);
  if (words.length && /^[\p{Lu}]{2,3}$/u.test(words[0])) return words[0];
  return words
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase("vi"))
    .join("");
}

/**
 * Thanh trên cùng (NV03): tên đơn vị bên trái, chấm đồng bộ và người đăng nhập bên phải.
 * Bấm vào người dùng mở menu chuyển màn và đăng xuất.
 */
export async function StaffBar({ area = "any", title, meta }: { area?: Area; title?: ReactNode; meta?: ReactNode }) {
  await connection();
  const staff = await requireStaff(area);
  const links = LINKS.filter((l) => canAccess(staff.role, l.area));
  const unit = title ?? (staff.role === "KITCHEN" ? "Bếp trung tâm" : staff.role === "PVP" ? "Phục vụ phòng" : staff.role === "ADMIN" && area === "admin" ? "Quản trị" : "Suất ăn nội trú");
  return (
    <header className="flex h-16 flex-none items-center justify-between gap-4 border-b border-line bg-surface px-5">
      <Link href="/" className="flex min-w-0 items-center gap-3.5 text-ink no-underline">
        <span className="shrink-0 text-primary">
          <Icon name="logo" size={28} />
        </span>
        <span className="min-w-0 truncate text-xl font-semibold">{unit}</span>
        {meta && <span className="meta num hidden shrink-0 whitespace-nowrap sm:inline">{meta}</span>}
      </Link>
      <div className="flex shrink-0 items-center gap-4">
        <SyncStatus at={vnTime(new Date())} />
        <details className="relative">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 rounded-xl px-1.5 text-[15px] text-muted [&::-webkit-details-marker]:hidden">
            <span className="flex size-9 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary-hover">
              {initials(staff.displayName)}
            </span>
            <span className="hidden flex-col leading-[18px] sm:flex">
              <b className="text-sm text-ink">{staff.displayName}</b>
              <span className="meta">{ROLE_LABEL[staff.role]}</span>
            </span>
            <Icon name="down" size={18} />
          </summary>
          <div className="card absolute top-[calc(100%+8px)] right-0 z-20 flex w-[280px] flex-col gap-1 p-2 shadow-[0_12px_32px_rgba(28,42,56,.18)]">
            <span className="meta px-3 pt-1 pb-1">Chuyển màn</span>
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-ink no-underline hover:bg-soft"
              >
                <span className="shrink-0 text-primary">
                  <Icon name={l.icon} size={22} />
                </span>
                {l.label}
              </Link>
            ))}
            <div className="my-1 border-t border-line" />
            <form action={logout}>
              <button
                type="submit"
                className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-semibold text-danger hover:bg-danger-soft"
              >
                <Icon name="exit" size={22} />
                Đăng xuất
              </button>
            </form>
          </div>
        </details>
      </div>
    </header>
  );
}

/** Khung chờ tải của thanh trên. */
export function StaffBarSkeleton() {
  return (
    <div className="flex h-16 flex-none items-center justify-between border-b border-line bg-surface px-5">
      <div className="skl h-6 w-56" />
      <div className="skl h-9 w-40" />
    </div>
  );
}
