import { Suspense, type ReactNode } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { db } from "@/server/db";
import { navBadges, navGroups } from "@/server/nav";
import { requireStaff } from "@/server/session";
import { NAV_COOKIE } from "@/server/nav-model";
import { SideNav, SideNavSkeleton } from "./side-nav-client";

async function StaffNav() {
  await connection();
  const staff = await requireStaff();
  const [badges, jar] = await Promise.all([navBadges(db, { role: staff.role }), cookies()]);
  return <SideNav groups={navGroups(staff.role)} badges={badges} collapsed={jar.get(NAV_COOKIE)?.value === "1"} />;
}

/** Khung chung các màn nhân viên: thanh điều hướng trái, bên phải là thanh trên và nội dung của từng màn. */
export function StaffFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1">
      <Suspense fallback={<SideNavSkeleton />}>
        <StaffNav />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
