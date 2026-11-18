import type { Metadata } from "next";
import { Suspense } from "react";
import { deptScopes } from "@/server/live";
import { connection } from "next/server";
import { db } from "@/server/db";
import { roomTodo, wardMeals } from "@/server/rounds";
import { photoUrl } from "@/server/photos";
import { TRAY_CHOICES, isTrayMeal } from "@/server/options";
import { requireStaff } from "@/server/session";
import { vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { Rounds } from "./rounds";
import { pickDate, pickDept } from "../date";
import { DeptPicker } from "../dept-picker";
import { getExtracted } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Lấy yêu cầu · Phục vụ phòng") };
}

/** PVP02 và PVP05: lấy yêu cầu, nhập giúp phòng chưa đặt và phiếu cần chọn lại. */
export default function RoundsPage({ searchParams }: PageProps<"/[lang]/pvp/di-buong">) {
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

async function Body({ searchParams }: Pick<PageProps<"/[lang]/pvp/di-buong">, "searchParams">) {
  await connection();
  await requireStaff("pvp");
  const t = await getExtracted();
  const mt = await getMealText();
  const sp = await searchParams;
  const { dept, departments, hint } = await pickDept(one(sp.khoa));
  if (!dept) return <p className="p-6">{t("Chưa có khoa nào.")}</p>;
  const today = vnToday();
  const date = await pickDate(one(sp.ngay));
  const [w, tags] = await Promise.all([
    wardMeals(db, { departmentId: dept.id, date, today }),
    db.restrictionTag.findMany({ where: { active: true }, orderBy: { label: "asc" } }),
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
        title={<DeptPicker value={dept.id} departments={departments} hint={hint} />}
        meta={`${t("Lấy yêu cầu")} · ${dm} · ${t("còn {n, plural, other {# phòng}}", { n: left })}${review ? ` · ${t("{n, plural, other {# phiếu}} cần chọn lại", { n: review })}` : ""}`}
        live={deptScopes(dept.id)}
      />
      <Rounds
        key={`${dept.id}-${date}`}
        deptId={dept.id}
        date={date}
        isToday={date === today}
        slots={w.slots.map((s) => ({
          meal: s.meal,
          label: mt.name(s.meal),
          locked: s.locked,
          cutoff: s.cutoffAt.toISOString(),
          dishes: s.dishes.map((d) => ({ ...d, photo: photoUrl({ id: d.dishId, photoVersion: d.photoVersion }, 160) })),
          guestDishes: s.guestDishes.map((d) => ({ ...d, photo: null })),
          guestPrice: s.guestPrice,
          choices: isTrayMeal(s.meal) ? TRAY_CHOICES.map((c) => ({ ...c })) : [],
        }))}
        rooms={rooms}
        tags={tags.map((g) => ({ code: g.code, label: g.label }))}
        initialRoom={Number(one(sp.phong)) || null}
        initialMeal={one(sp.bua) ?? null}
      />
    </>
  );
}
