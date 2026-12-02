import { Suspense, type ReactNode } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { db } from "@/server/db";
import { navBadges, navGroups } from "@/server/nav";
import { requireStaff } from "@/server/session";
import { NAV_COOKIE } from "@/server/nav-model";
import { DEPT_COOKIE } from "@/app/[lang]/(staff)/room-service/dept-cookie";
import { SideNav, SideNavSkeleton } from "./side-nav-client";

async function StaffNav() {
  await connection();
  const staff = await requireStaff();
  const jar = await cookies();
  // Khoa đang chọn ở màn điều dưỡng, phục vụ phòng (cookie), để số trên mục Phòng khớp "Cần xử lý" của khoa đó.
  const dept = Number(jar.get(DEPT_COOKIE)?.value);
  const badges = await navBadges(db, { role: staff.role, departmentId: Number.isInteger(dept) && dept > 0 ? dept : undefined });
  return <SideNav groups={navGroups(staff.role)} badges={badges} collapsed={jar.get(NAV_COOKIE)?.value === "1"} />;
}

/** Khung chung các màn nhân viên: thanh điều hướng trái, bên phải là thanh trên và nội dung của từng màn. */
export function StaffFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1">
      {/* data-side-nav: trang in ẩn thanh trái cả ở bản xem trên màn hình. */}
      <div data-side-nav className="contents">
        <Suspense fallback={<SideNavSkeleton />}>
          <StaffNav />
        </Suspense>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
