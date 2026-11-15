import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { roomTodo, wardMeals } from "@/server/rounds";
import { photoUrl } from "@/server/photos";
import { TRAY_CHOICES, isTrayMeal } from "@/server/options";
import { requireStaff } from "@/server/session";
import { vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/_components/staff-bar";
import { CardSkeleton } from "@/app/_components/states";
import { pickDate } from "../date";
import { Rounds } from "./rounds";
import { deptShort } from "@/app/_components/dept";

export const metadata: Metadata = { title: "Đi buồng · Phục vụ phòng" };

/** PVP02 và PVP05: đi buồng, nhập giúp phòng chưa đặt và phiếu cần chọn lại. */
export default function RoundsPage({ searchParams }: PageProps<"/pvp/di-buong">) {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="p-5">
            <CardSkeleton rows={4} />
          </div>
        </>
      }
    >
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Body({ searchParams }: Pick<PageProps<"/pvp/di-buong">, "searchParams">) {
  await connection();
  await requireStaff("pvp");
  const sp = await searchParams;
  const departments = await db.department.findMany({ orderBy: { id: "asc" } });
  const dept = departments.find((d) => String(d.id) === one(sp.khoa)) ?? departments[0];
  if (!dept) return <p className="p-6">Chưa có khoa nào.</p>;
  const today = vnToday();
  const date = await pickDate(one(sp.ngay));
  const [w, tags] = await Promise.all([
    wardMeals(db, { departmentId: dept.id, date, today }),
    db.restrictionTag.findMany({ orderBy: { label: "asc" } }),
  ]);
  const rooms = w.rooms
    .filter((r) => r.admission)
    .map((r) => ({ ...r, admission: r.admission!, todo: roomTodo(r, w.slots) }));
  const left = rooms.filter((r) => r.todo.missing || r.todo.review).length;
  const review = rooms.reduce((n, r) => n + r.todo.review, 0);
  const dm = `${date.slice(8, 10)}/${date.slice(5, 7)}`;

  return (
    <>
      <StaffBar
        area="pvp"
        title={`Đi buồng · ${dm}`}
        meta={`${dept.name} · còn ${left} phòng${review ? ` · ${review} phiếu cần chọn lại` : ""}`}
      />
      <Rounds
        key={`${dept.id}-${date}`}
        deptId={dept.id}
        departments={departments.map((d) => ({ id: d.id, name: deptShort(d.name) }))}
        date={date}
        isToday={date === today}
        slots={w.slots.map((s) => ({
          meal: s.meal,
          label: s.label,
          locked: s.locked,
          cutoff: s.cutoffAt.toISOString(),
          dishes: s.dishes.map((d) => ({ ...d, photo: photoUrl({ id: d.dishId, photoVersion: d.photoVersion }, 160) })),
          guestDishes: s.guestDishes.map((d) => ({ ...d, photo: null })),
          guestPrice: s.guestPrice,
          choices: isTrayMeal(s.meal) ? TRAY_CHOICES.map((c) => ({ ...c })) : [],
        }))}
        rooms={rooms}
        tags={tags.map((t) => ({ code: t.code, label: t.label }))}
        initialRoom={Number(one(sp.phong)) || null}
        initialMeal={one(sp.bua) ?? null}
      />
    </>
  );
}
