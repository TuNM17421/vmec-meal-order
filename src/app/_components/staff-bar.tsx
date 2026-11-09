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
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-200 pb-3 text-sm dark:border-zinc-800">
      <nav className="flex flex-wrap gap-3">
        {LINKS.filter((l) => canAccess(staff.role, l.area)).map((l) => (
          <Link key={l.href} href={l.href} className="font-medium underline-offset-4 hover:underline">
            {l.label}
          </Link>
        ))}
      </nav>
      <span className="ml-auto text-zinc-500">
        {staff.displayName} · {ROLE_LABEL[staff.role]}
      </span>
      <form action={logout}>
        <button type="submit" className="text-zinc-500 underline-offset-4 hover:underline">
          Đăng xuất
        </button>
      </form>
    </div>
  );
}
