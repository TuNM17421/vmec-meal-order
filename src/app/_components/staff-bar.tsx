import Link from "next/link";
import { requireStaff } from "@/server/session";
import { canAccess, type Area } from "@/server/auth";
import { logout } from "@/app/dang-nhap/actions";

const LINKS: { href: string; label: string; area: Area }[] = [
  { href: "/", label: "Tổng quan", area: "any" },
  { href: "/bep/thuc-don", label: "Thực đơn", area: "kitchen" },
  { href: "/bep/mon", label: "Danh mục món", area: "kitchen" },
  { href: "/dieu-duong", label: "Điều dưỡng", area: "nurse" },
];

const ROLE_LABEL = { KITCHEN: "Bếp", PVP: "PVP", NURSE: "Điều dưỡng", ADMIN: "Admin" } as const;

/** Thanh trên cùng: menu theo vai trò, tên người đăng nhập, nút đăng xuất. */
export async function StaffBar({ area = "any" }: { area?: Area }) {
  const staff = await requireStaff(area);
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line pb-3 text-[15px]">
      <nav className="flex flex-wrap gap-5">
        {LINKS.filter((l) => canAccess(staff.role, l.area)).map((l) => (
          <Link key={l.href} href={l.href} className="font-semibold text-ink underline-offset-4 hover:text-primary hover:underline">
            {l.label}
          </Link>
        ))}
      </nav>
      <span className="ml-auto text-muted">
        {staff.displayName} · {ROLE_LABEL[staff.role]}
      </span>
      <form action={logout}>
        <button type="submit" className="text-muted underline-offset-4 hover:underline">
          Đăng xuất
        </button>
      </form>
    </div>
  );
}
