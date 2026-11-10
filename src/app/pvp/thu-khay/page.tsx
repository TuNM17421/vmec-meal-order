import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { EATEN_LEVELS, TRAY_REASONS, isServed, lastServedMeal, trayList } from "@/server/feedback";
import { MEALS } from "@/server/menu";
import { requireStaff } from "@/server/session";
import { addDays, vnTime, vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/_components/staff-bar";
import { CardSkeleton, EmptyState } from "@/app/_components/states";
import { Icon } from "@/app/_components/icons";
import { TrayRows } from "./tray";

export const metadata: Metadata = { title: "Thu khay · Phục vụ phòng" };

/** PVP03: thu khay. Mỗi phòng một hàng với 3 mức Hết, Một nửa, Ít; bỏ thừa thì chọn lý do. */
export default function TrayPage({ searchParams }: PageProps<"/pvp/thu-khay">) {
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

async function Tray({ searchParams }: Pick<PageProps<"/pvp/thu-khay">, "searchParams">) {
  await connection();
  await requireStaff("pvp");
  const sp = await searchParams;
  const now = new Date();
  const departments = await db.department.findMany({ orderBy: { floor: "asc" } });
  const dept = departments.find((d) => String(d.id) === one(sp.khoa)) ?? departments[0];
  if (!dept) return <p className="p-6">Chưa có khoa nào.</p>;
  const today = vnToday(now);
  const yesterday = addDays(today, -1);
  const last = lastServedMeal(now);
  const date = one(sp.ngay) === today || one(sp.ngay) === yesterday ? one(sp.ngay)! : last.date;
  const meal: Meal = MEALS.find((m) => m.meal === one(sp.bua) && isServed(date, m.meal, now))?.meal ?? (date === last.date ? last.meal : "TOI");
  const list = await trayList(db, { departmentId: dept.id, date, meal, now });
  const done = list.rows.filter((r) => r.level).length;
  const base = `/pvp/thu-khay?khoa=${dept.id}`;
  const label = MEALS.find((m) => m.meal === meal)!.label;

  return (
    <>
      <StaffBar area="pvp" title={`Thu khay · ${dept.name.replace(" (mock)", "")}`} meta={`${date.slice(8, 10)}/${date.slice(5, 7)}`} />
      <main className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col gap-3.5 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          {departments.length > 1 &&
            departments.map((d) => (
              <Link key={d.id} href={`/pvp/thu-khay?khoa=${d.id}&ngay=${date}&bua=${meal}`} className={`chip min-h-10 no-underline ${d.id === dept.id ? "on" : ""}`}>
                {d.name.replace("Khoa ", "").replace(" (mock)", "")}
              </Link>
            ))}
          <span className="mx-1 h-6 border-l border-line" />
          {[yesterday, today].map((d, i) => (
            <Link key={d} href={`${base}&ngay=${d}`} className={`chip min-h-10 no-underline ${d === date ? "on" : ""}`}>
              {i === 0 ? "Hôm qua" : "Hôm nay"}
            </Link>
          ))}
          <span className="ml-auto text-[15px] text-muted">
            Đã thu <b className="num text-ink">{done}</b>/<span className="num">{list.rows.length}</span> khay bữa {label.toLowerCase()}
          </span>
        </div>
        <nav aria-label="Chọn bữa" className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-surface p-1">
          {MEALS.map((m) => {
            const served = isServed(date, m.meal, now);
            const on = m.meal === meal;
            const cls = `flex min-h-14 items-center justify-center gap-1.5 rounded-xl text-lg font-semibold no-underline ${on ? "bg-primary text-white" : served ? "text-muted" : "text-line"}`;
            return served ? (
              <Link key={m.meal} href={`${base}&ngay=${date}&bua=${m.meal}`} aria-current={on ? "page" : undefined} className={cls}>
                {m.label}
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
