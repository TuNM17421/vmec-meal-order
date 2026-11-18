import type { Metadata } from "next";
import Link from "next/link";
import { deptScopes } from "@/server/live";
import { Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { EATEN_LEVELS, TRAY_REASONS, isServed, lastServedMeal, trayList } from "@/server/feedback";
import { MEALS } from "@/server/menu";
import { requireStaff } from "@/server/session";
import { addDays, vnTime, vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { CardSkeleton, EmptyState } from "@/app/[lang]/_components/states";
import { Icon } from "@/app/[lang]/_components/icons";
import { TrayRows } from "./tray";
import { pickDept } from "../date";
import { DeptPicker } from "../dept-picker";

export const metadata: Metadata = { title: "Thu khay · Phục vụ phòng" };

/** PVP03: thu khay. Mỗi phòng một hàng với 3 mức Hết, Một nửa, Ít; bỏ thừa thì chọn lý do. */
export default function TrayPage({ searchParams }: PageProps<"/[lang]/pvp/thu-khay">) {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="p-5">
            <CardSkeleton rows={5} />
          </div>
        </>
      }
    >
      <Tray searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Tray({ searchParams }: Pick<PageProps<"/[lang]/pvp/thu-khay">, "searchParams">) {
  await connection();
  await requireStaff("pvp");
  const sp = await searchParams;
  const now = new Date();
  const { dept, departments, hint } = await pickDept(one(sp.khoa));
  if (!dept) return <p className="p-6">Chưa có khoa nào.</p>;
  const today = vnToday(now);
  const yesterday = addDays(today, -1);
  const last = lastServedMeal(now);
  const date = one(sp.ngay) === today || one(sp.ngay) === yesterday ? one(sp.ngay)! : last.date;
  const meal: Meal = MEALS.find((m) => m.meal === one(sp.bua) && isServed(date, m.meal, now))?.meal ?? (date === last.date ? last.meal : "TOI");
  // Số khay đã thu của từng bữa đã phát, hiện ngay trong thẻ bữa.
  const lists = await Promise.all(
    MEALS.map((m) => (isServed(date, m.meal, now) ? trayList(db, { departmentId: dept.id, date, meal: m.meal, now }) : null)),
  );
  const list = lists[MEALS.findIndex((m) => m.meal === meal)] ?? (await trayList(db, { departmentId: dept.id, date, meal, now }));
  const base = `/pvp/thu-khay?khoa=${dept.id}`;
  const label = MEALS.find((m) => m.meal === meal)!.label;

  return (
    <>
      <StaffBar
        area="pvp"
        title={<DeptPicker value={dept.id} departments={departments} hint={hint} />}
        meta={`Thu khay · ${date.slice(8, 10)}/${date.slice(5, 7)}`}
        live={deptScopes(dept.id)}
      />
      <main className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col gap-3.5 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          {[yesterday, today].map((d, i) => (
            <Link key={d} href={`${base}&ngay=${d}`} className={`chip min-h-10 no-underline ${d === date ? "on" : ""}`}>
              {i === 0 ? "Hôm qua" : "Hôm nay"}
            </Link>
          ))}
        </div>
        <nav aria-label="Chọn bữa" className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-surface p-1">
          {MEALS.map((m, i) => {
            const served = isServed(date, m.meal, now);
            const on = m.meal === meal;
            const l = lists[i];
            const cls = `flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl text-lg font-semibold no-underline ${on ? "bg-primary text-white" : served ? "text-ink" : "text-line"}`;
            return served ? (
              <Link key={m.meal} href={`${base}&ngay=${date}&bua=${m.meal}`} aria-current={on ? "page" : undefined} className={cls}>
                {m.label}
                {l && l.rows.length > 0 && (
                  <small className={`num text-[13px] font-medium ${on ? "" : "text-muted"}`}>
                    Đã thu {l.rows.filter((r) => r.level).length}/{l.rows.length}
                  </small>
                )}
              </Link>
            ) : (
              <span key={m.meal} className={cls} aria-disabled="true">
                {m.label}
                <Icon name="clock" size={16} />
              </span>
            );
          })}
        </nav>
        {!list.served ? (
          <EmptyState icon="clock" title={`Bữa ${label.toLowerCase()} chưa phát`}>Thu khay sau {vnTime(list.serveAt)}</EmptyState>
        ) : list.rows.length === 0 ? (
          <EmptyState icon="list" title="Không có khay nào">Bữa này khoa không có suất bệnh nhân</EmptyState>
        ) : (
          <TrayRows
            key={`${dept.id}-${date}-${meal}`}
            rows={list.rows}
            levels={EATEN_LEVELS}
            reasons={TRAY_REASONS.map((r) => ({ code: r.code, label: r.label }))}
          />
        )}
      </main>
    </>
  );
}
