import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { wardMeals } from "@/server/rounds";
import { requireStaff } from "@/server/session";
import { addDays, vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/_components/staff-bar";
import { AutoRefresh } from "@/app/_components/auto-refresh";
import { CardSkeleton } from "@/app/_components/states";
import { pickDate } from "./date";
import { DietBadge, dietStyle } from "@/app/_components/diet";
import { Icon } from "@/app/_components/icons";
import { deptShort, deptTitle } from "@/app/_components/dept";

export const metadata: Metadata = { title: "Tổng quan khoa · Phục vụ phòng" };

/** PVP04: lưới phòng của một khoa cho một bữa, xem nhanh phòng nào đã đặt món gì, phòng nào chưa. */
export default function PvpOverview({ searchParams }: PageProps<"/pvp">) {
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
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Overview({ searchParams }: Pick<PageProps<"/pvp">, "searchParams">) {
  await connection();
  await requireStaff("pvp");
  const sp = await searchParams;
  const departments = await db.department.findMany({ orderBy: { id: "asc" } });
  const dept = departments.find((d) => String(d.id) === one(sp.khoa)) ?? departments[0];
  if (!dept) return <p className="p-6">Chưa có khoa nào.</p>;
  const today = vnToday();
  const date = await pickDate(one(sp.ngay));
  const w = await wardMeals(db, { departmentId: dept.id, date });
  const meal: Meal = (["SANG", "TRUA", "TOI"] as const).find((m) => m === one(sp.bua)) ?? w.slots.find((s) => !s.locked)?.meal ?? "TOI";
  const mi = w.slots.findIndex((s) => s.meal === meal);
  const slot = w.slots[mi];
  const occupied = w.rooms.filter((r) => r.admission);
  const base = `/pvp?khoa=${dept.id}&ngay=${date}`;
  const dm = `${date.slice(8, 10)}/${date.slice(5, 7)}`;

  const byDish = new Map<string, { bn: number; g: number }>();
  let totBn = 0;
  let totG = 0;
  let todo = 0;
  let alg = 0;
  for (const r of occupied) {
    const m = r.admission!.meals[mi];
    if (!m.patient) {
      todo++;
      continue;
    }
    totBn++;
    if (m.patient.tags.length || r.admission!.restrictions.length) alg++;
    const row = byDish.get(m.patient.name) ?? { bn: 0, g: 0 };
    row.bn++;
    byDish.set(m.patient.name, row);
    for (const g of m.guests) {
      const x = byDish.get(g.name) ?? { bn: 0, g: 0 };
      x.g += g.quantity;
      totG += g.quantity;
      byDish.set(g.name, x);
    }
  }
  const dishRows = [...byDish.entries()].map(([name, v]) => ({ name, ...v, t: v.bn + v.g })).sort((a, b) => b.t - a.t);
  const tagLabel = new Map((await db.restrictionTag.findMany()).map((t) => [t.code, t.label]));

  return (
    <>
      <StaffBar area="pvp" title={deptTitle(dept)} meta={dm} />
      <AutoRefresh />
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-3.5 lg:flex-row">
        <main className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {departments.length > 1 &&
              departments.map((d) => (
                <Link key={d.id} href={`/pvp?khoa=${d.id}&ngay=${date}&bua=${meal}`} className={`chip min-h-10 no-underline ${d.id === dept.id ? "on" : ""}`}>
                  {deptShort(d.name)}
                </Link>
              ))}
            <span className="mx-1 h-6 border-l border-line" />
            {[today, addDays(today, 1)].map((d, i) => (
              <Link key={d} href={`/pvp?khoa=${dept.id}&ngay=${d}&bua=${meal}`} className={`chip min-h-10 no-underline ${d === date ? "on" : ""}`}>
                {i === 0 ? "Hôm nay" : "Ngày mai"}
              </Link>
            ))}
            <Link href={`/pvp/di-buong?khoa=${dept.id}&ngay=${date}`} className="btn btn-pri btn-sm ml-auto min-h-12 no-underline">
              <Icon name="bed" size={20} />
              Đi buồng
            </Link>
          </div>
          <nav aria-label="Chọn bữa" className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-surface p-1">
            {w.slots.map((s, i) => {
              const n = occupied.filter((r) => r.admission!.meals[i].patient).length;
              const on = s.meal === meal;
              return (
                <Link
                  key={s.meal}
                  href={`${base}&bua=${s.meal}`}
                  aria-current={on ? "page" : undefined}
                  className={`flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl text-lg font-semibold no-underline ${on ? "bg-primary text-white" : "text-muted"}`}
                >
                  <span className="flex items-center gap-1.5">
                    {s.label}
                    {s.locked && <Icon name="lock" size={16} />}
                  </span>
                  <small className="num text-[13px] font-medium">
                    {n}/{occupied.length} đã đặt
                  </small>
                </Link>
              );
            })}
          </nav>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {w.rooms.map((r) => {
              const a = r.admission;
              if (!a) {
                return (
                  <div key={r.roomId} className="flex h-[150px] flex-col gap-1 rounded-[14px] border-[1.5px] border-dashed border-line bg-soft p-2.5 pl-4 text-muted">
                    <b className="num truncate text-lg text-ink">{r.roomCode}</b>
                    <span className="text-sm">Phòng trống</span>
                  </div>
                );
              }
              const m = a.meals[mi];
              const notes = [...new Set([...(m.patient?.tags ?? []), ...a.restrictions])].map((c) => tagLabel.get(c) ?? c);
              const cls = !m.patient ? "border-2 border-dashed border-muted" : m.needsReview ? "border-2 border-d-dtd" : notes.length ? "border-2 border-danger" : "border-[1.5px] border-line";
              return (
                <Link
                  key={r.roomId}
                  href={`/pvp/di-buong?khoa=${dept.id}&ngay=${date}&phong=${r.roomId}&bua=${meal}`}
                  aria-label={`Phòng ${r.roomCode}, ${m.patient ? `bệnh nhân ${m.patient.name}` : "chưa đặt"}`}
                  className={`relative flex h-[150px] min-w-0 flex-col gap-1 overflow-hidden rounded-[14px] bg-surface p-2.5 pl-4 text-sm text-ink no-underline hover:border-primary ${cls}`}
                >
                  <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${dietStyle(a.dietCode).bar}`} />
                  <span className="flex min-w-0 items-baseline justify-between gap-1">
                    <b className="num min-w-0 truncate text-lg">{r.roomCode}</b>
                    {m.needsReview && <span className="pill pill-warn h-6 px-2 text-xs">Chọn lại</span>}
                  </span>
                  <span className="flex min-w-0 gap-1.5 text-[15px] font-semibold leading-5">
                    <span className="w-11 flex-none text-xs leading-5 font-bold text-primary-hover">BN</span>
                    <span className={`line-clamp-2 min-w-0 ${m.patient ? "" : "text-muted"} ${m.patient && !m.patient.onMenu ? "line-through" : ""}`}>
                      {m.patient?.name ?? (slot.locked ? "Không đặt" : "Chưa đặt")}
                    </span>
                  </span>
                  {m.guests.slice(0, 2).map((g) => (
                    <span key={g.dishId} className="flex min-w-0 gap-1.5 text-sm leading-5">
                      <span className="w-11 flex-none text-xs leading-5 font-bold text-muted">Khách</span>
                      <span className="min-w-0 flex-1 truncate">{g.name}</span>
                      <b className="num">×{g.quantity}</b>
                    </span>
                  ))}
                  {m.guests.length > 2 && <span className="pl-10 text-xs text-muted">+{m.guests.length - 2} món</span>}
                  <span className="mt-auto flex flex-wrap items-center gap-1">
                    <DietBadge code={a.dietCode} name={a.dietName} />
                    {notes.slice(0, 1).map((n) => (
                      <span key={n} className="pill pill-warn h-6 px-2 text-xs">
                        {n}
                      </span>
                    ))}
                  </span>
                </Link>
              );
            })}
          </div>
        </main>
        <aside className="card flex flex-none flex-col gap-2 p-4 lg:w-[260px]">
          <b className="text-base">Tổng bữa {slot.label.toLowerCase()}</b>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-primary-soft px-3 py-2.5">
              <span className="meta">Bệnh nhân</span>
              <div className="num text-2xl font-semibold text-primary-hover">{totBn}</div>
            </div>
            <div className="rounded-xl bg-soft px-3 py-2.5">
              <span className="meta">Khách</span>
              <div className="num text-2xl font-semibold">{totG}</div>
            </div>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_34px_44px_40px] gap-1.5 pt-1.5 text-[13px] font-semibold text-muted">
            <span>Món</span>
            <span className="text-right">BN</span>
            <span className="text-right">Khách</span>
            <span className="text-right">Tổng</span>
          </div>
          {dishRows.map((d) => (
            <div key={d.name} className="num grid grid-cols-[minmax(0,1fr)_34px_44px_40px] gap-1.5 border-b border-line py-2 text-[15px]">
              <span className="truncate" title={d.name}>
                {d.name}
              </span>
              <span className="text-right">{d.bn}</span>
              <span className="text-right">{d.g}</span>
              <b className="text-right">{d.t}</b>
            </div>
          ))}
          {!dishRows.length && <span className="meta">Chưa có phiếu nào</span>}
          <div className="mt-auto flex flex-col gap-1.5 pt-3 text-sm">
            <div className="flex justify-between">
              <span>Phòng chưa đặt</span>
              <b className="num">{todo}</b>
            </div>
            <div className="flex justify-between">
              <span>Có kiêng khem</span>
              <b className="num text-danger">{alg}</b>
            </div>
            <div className="flex justify-between">
              <span>Phòng trống</span>
              <b className="num">{w.rooms.length - occupied.length}</b>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
