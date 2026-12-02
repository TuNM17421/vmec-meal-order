import type { Metadata } from "next";
import Link from "next/link";
import { deptScopes } from "@/server/live";
import { Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { wardMeals, type RoomMeal, type WardRoom } from "@/server/rounds";
import { requireStaff } from "@/server/session";
import { addDays, vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { pickDate, pickDept } from "./date";
import { DeptPicker } from "./dept-picker";
import { DietBadge, dietStyle } from "@/app/[lang]/_components/diet";
import { Icon } from "@/app/[lang]/_components/icons";
import { Seg } from "@/app/[lang]/_components/seg";
import { getExtracted } from "next-intl/server";
import { useExtracted } from "next-intl";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Tổng quan khoa · Phục vụ phòng") };
}

/** PVP04: lưới phòng của một khoa cho một bữa (hoặc cả ngày), xem nhanh phòng nào đã đặt món gì, phòng nào chưa. */
export default function PvpOverview({ searchParams }: PageProps<"/[lang]/room-service">) {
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

type Occupied = WardRoom & { admission: NonNullable<WardRoom["admission"]> };

/** Cộng suất theo món của các bữa đã chọn. */
function totals(rooms: Occupied[], idx: number[]) {
  const byDish = new Map<string, { bn: number; g: number }>();
  for (const r of rooms) {
    for (const i of idx) {
      const m = r.admission.meals[i];
      if (!m.patient) continue;
      const row = byDish.get(m.patient.name) ?? { bn: 0, g: 0 };
      row.bn++;
      byDish.set(m.patient.name, row);
      for (const g of m.guests) {
        const x = byDish.get(g.name) ?? { bn: 0, g: 0 };
        x.g += g.quantity;
        byDish.set(g.name, x);
      }
    }
  }
  const rows = [...byDish.entries()].map(([name, v]) => ({ name, ...v, t: v.bn + v.g })).sort((a, b) => b.t - a.t);
  return { rows, bn: rows.reduce((n, r) => n + r.bn, 0), g: rows.reduce((n, r) => n + r.g, 0) };
}

async function Overview({ searchParams }: Pick<PageProps<"/[lang]/room-service">, "searchParams">) {
  await connection();
  await requireStaff("pvp");
  const tx = await getExtracted();
  const mt = await getMealText();
  const SHORT: Record<Meal, string> = { SANG: tx("S"), TRUA: tx("T"), TOI: tx("Tối") };
  const sp = await searchParams;
  const { dept, departments, hint, mine } = await pickDept(one(sp.departmentId));
  if (!dept) return <p className="p-6">{tx("Chưa có khoa nào.")}</p>;
  const today = vnToday();
  const date = await pickDate(one(sp.date));
  const w = await wardMeals(db, { departmentId: dept.id, date });
  const allDay = one(sp.meal) === "NGAY";
  const meal: Meal = (["SANG", "TRUA", "TOI"] as const).find((m) => m === one(sp.meal)) ?? w.slots.find((s) => !s.locked)?.meal ?? "TOI";
  const mi = w.slots.findIndex((s) => s.meal === meal);
  const idx = allDay ? [0, 1, 2] : [mi];
  const occupied = w.rooms.filter((r): r is Occupied => !!r.admission);
  const empty = w.rooms.filter((r) => !r.admission);
  const base = `/room-service?departmentId=${dept.id}&date=${date}`;
  const dm = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  const tagLabel = new Map((await db.restrictionTag.findMany()).map((t) => [t.code, t.label]));

  const t = totals(occupied, idx);
  // Phòng chưa đặt: còn bữa mở chưa có phiếu (bữa đã chốt không đặt thì thôi).
  const missing = (r: Occupied) => idx.filter((i) => !r.admission.meals[i].patient && !w.slots[i].locked && w.slots[i].dishes.length).length;
  const review = (r: Occupied) => idx.some((i) => r.admission.meals[i].needsReview && !w.slots[i].locked);
  const todo = occupied.filter((r) => missing(r) > 0).length;
  const alg = occupied.filter((r) => r.admission.restrictions.length || idx.some((i) => r.admission.meals[i].patient?.tags.length)).length;
  const tabs = [
    ...w.slots.map((s, i) => {
      const rooms = occupied.filter((r) => r.admission.meals[i].patient).length;
      return { key: s.meal as string, label: mt.name(s.meal), locked: s.locked, on: !allDay && s.meal === meal, rooms };
    }),
    { key: "NGAY", label: tx("Cả ngày"), locked: false, on: allDay, rooms: null as number | null },
  ];

  return (
    <>
      <StaffBar area="pvp" title={<DeptPicker value={dept.id} departments={departments} hint={hint} mine={mine} />} meta={dm} live={deptScopes(dept.id)} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-3.5 lg:flex-row">
        <main className="flex min-w-0 flex-none flex-col gap-3 lg:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {[today, addDays(today, 1)].map((d, i) => (
              <Link key={d} href={`/room-service?departmentId=${dept.id}&date=${d}&meal=${allDay ? "NGAY" : meal}`} className={`chip min-h-10 no-underline ${d === date ? "on" : ""}`}>
                {i === 0 ? tx("Hôm nay") : tx("Ngày mai")}
              </Link>
            ))}
            <Link href={`/room-service/rounds?departmentId=${dept.id}&date=${date}`} className="btn btn-pri btn-sm ml-auto min-h-12 no-underline">
              <Icon name="bed" size={20} />
              {tx("Lấy yêu cầu")}
            </Link>
          </div>
          {/* Thumb xanh trượt dưới bữa đang chọn (Seg), chữ đổi màu theo thumb. */}
          <Seg as="nav" aria-label={tx("Chọn bữa")} thumbClassName="bg-primary" className="seg-solid grid grid-cols-4 gap-1 rounded-2xl border border-line bg-surface p-1">
            {tabs.map((s) => (
              <Link
                key={s.key}
                href={`${base}&meal=${s.key}`}
                aria-current={s.on ? "page" : undefined}
                className={`flex min-h-[72px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-center text-lg font-semibold no-underline ${s.on ? "bg-primary text-white" : "text-ink"}`}
              >
                <span className="flex items-center gap-1.5">
                  {s.label}
                  {s.locked && <Icon name="lock" size={16} />}
                </span>
                {/* Chỉ ghi số phòng đã đặt; bỏ số suất (Cả ngày không có dòng phụ). */}
                {s.rooms !== null && (
                  <small className={`seg-sub num text-sm leading-4 font-medium ${s.on ? "" : "text-muted"}`}>
                    {tx("{rooms}/{total} phòng", { rooms: String(s.rooms), total: String(occupied.length) })}
                  </small>
                )}
              </Link>
            ))}
          </Seg>
          {occupied.length === 0 && <p className="note">{tx("Khoa chưa có người bệnh nào.")}</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-5">
            {occupied.map((r) => {
              const a = r.admission;
              const notes = [...new Set([...a.restrictions, ...idx.flatMap((i) => a.meals[i].patient?.tags ?? [])])].map((c) => tagLabel.get(c) ?? c);
              const miss = missing(r);
              const rev = review(r);
              // Viền chỉ nói trạng thái phiếu: cam liền là cần chọn lại, cam đứt và nền cam nhạt là chưa đặt.
              const m = a.meals[mi];
              // Bữa đang xem (hoặc cả ngày) còn chưa đặt: bếp không nấu mặc định nên ô được tô cam để đi hỏi.
              const unordered = allDay ? miss > 0 : !m.patient && !w.slots[mi].locked && w.slots[mi].dishes.length > 0;
              const cls = rev ? "border-2 border-d-dtd bg-surface" : unordered ? "border-2 border-dashed border-d-dtd bg-warn-soft" : "border-[1.5px] border-line bg-surface";
              return (
                <Link
                  key={r.roomId}
                  href={`/room-service/rounds?departmentId=${dept.id}&date=${date}&room=${r.roomId}${allDay ? "" : `&meal=${meal}`}`}
                  aria-label={`${tx("Phòng {code}", { code: r.roomCode })}, ${a.label}, ${rev ? tx("cần chọn lại") : unordered ? tx("chưa đặt") : tx("đã đặt")}`}
                  className={`relative flex min-h-[150px] min-w-0 flex-col gap-1 overflow-hidden rounded-ctl p-2.5 pl-4 text-sm text-ink no-underline hover:border-primary ${cls}`}
                >
                  <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${dietStyle(a.dietCode).bar}`} />
                  <b className="num min-w-0 truncate text-lg" title={r.roomCode}>
                    {r.roomCode}
                  </b>
                  <span className="-mt-1 flex min-w-0 items-center justify-between gap-1">
                    <span className="meta min-w-0 truncate">{a.label}</span>
                    {rev ? <span className="pill pill-warn h-6 flex-none px-2 text-xs">{tx("Chọn lại")}</span> : unordered ? <span className="pill pill-warn h-6 flex-none px-2 text-xs">{allDay ? tx("Chưa đặt {n, number}", { n: miss }) : tx("Chưa đặt")}</span> : null}
                  </span>
                  {allDay ? (
                    w.slots.map((s, i) => <MealLine key={s.meal} label={SHORT[s.meal]} m={a.meals[i]} locked={s.locked} />)
                  ) : (
                    <>
                      <span className="flex min-w-0 gap-1.5 text-base leading-5 font-semibold">
                        <span className="w-9 flex-none text-xs leading-5 font-bold text-primary-hover">{tx("BN")}</span>
                        <span className={`line-clamp-2 min-w-0 ${m.patient ? "" : w.slots[mi].locked ? "text-muted" : "font-bold text-d-dtd"} ${m.patient && !m.patient.onMenu ? "line-through" : ""}`}>
                          {m.patient?.name ?? (w.slots[mi].locked ? tx("Không đặt") : tx("Chưa đặt"))}
                        </span>
                      </span>
                      {m.guests.slice(0, 2).map((g) => (
                        <span key={g.dishId} className="flex min-w-0 gap-1.5 text-sm leading-5">
                          <span className="w-9 flex-none text-xs leading-5 font-bold text-muted">{tx("Khách")}</span>
                          <span className="min-w-0 flex-1 truncate">{g.name}</span>
                          <b className="num">×{g.quantity}</b>
                        </span>
                      ))}
                      {m.guests.length > 2 && <span className="pl-[42px] text-xs text-muted">{tx("+{n, plural, other {# món}}", { n: m.guests.length - 2 })}</span>}
                    </>
                  )}
                  <span className="mt-auto flex flex-wrap items-center gap-1 pt-1">
                    <DietBadge code={a.dietCode} name={a.dietName} />
                    {notes.slice(0, 1).map((n) => (
                      <span key={n} className="pill pill-warn h-6 px-2 text-xs">
                        {n}
                      </span>
                    ))}
                    {notes.length > 1 && <span className="meta text-xs">+{notes.length - 1}</span>}
                  </span>
                </Link>
              );
            })}
          </div>
          {empty.length > 0 && (
            <details className="more card px-4 py-1">
              <summary className="num">{tx("{n, plural, other {# phòng trống}}", { n: empty.length })}</summary>
              <div className="body flex flex-wrap gap-1.5">
                {empty.map((r) => (
                  <span key={r.roomId} className="num rounded-lg border border-dashed border-line bg-soft px-2.5 py-1 text-sm text-muted">
                    {r.roomCode}
                  </span>
                ))}
              </div>
            </details>
          )}
        </main>
        <aside className="card flex flex-none flex-col gap-2 p-4 lg:w-[280px] lg:self-start">
          <b className="text-base">{allDay ? tx("Tổng cả ngày") : tx("Tổng {meal}", { meal: mt.title(meal).toLowerCase() })}</b>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-primary-soft px-3 py-2.5">
              <span className="meta">{tx("Bệnh nhân")}</span>
              <div className="num text-2xl font-semibold text-primary-hover">{t.bn}</div>
            </div>
            <div className="rounded-xl bg-soft px-3 py-2.5">
              <span className="meta">{tx("Khách")}</span>
              <div className="num text-2xl font-semibold">{t.g}</div>
            </div>
          </div>
          <details className="more" open>
            <summary>{tx("Theo món ({n, number})", { n: t.rows.length })}</summary>
            <div className="body flex flex-col">
              <div className="grid grid-cols-[minmax(0,1fr)_34px_44px_40px] gap-1.5 text-sm font-semibold text-muted">
                <span>{tx("Món")}</span>
                <span className="text-right">{tx("BN")}</span>
                <span className="text-right">{tx("Khách")}</span>
                <span className="text-right">{tx("Tổng")}</span>
              </div>
              {t.rows.map((d) => (
                <div key={d.name} className="num grid grid-cols-[minmax(0,1fr)_34px_44px_40px] gap-1.5 border-b border-line py-2 text-base">
                  <span className="line-clamp-2" title={d.name}>
                    {d.name}
                  </span>
                  <span className="text-right">{d.bn}</span>
                  <span className="text-right">{d.g}</span>
                  <b className="text-right">{d.t}</b>
                </div>
              ))}
              {t.rows.length > 0 ? (
                <div className="num grid grid-cols-[minmax(0,1fr)_34px_44px_40px] gap-1.5 border-t-2 border-ink py-2 text-base font-bold">
                  <span>{tx("Cộng")}</span>
                  <span className="text-right">{t.bn}</span>
                  <span className="text-right">{t.g}</span>
                  <span className="text-right">{t.bn + t.g}</span>
                </div>
              ) : (
                <span className="meta">{tx("Chưa có phiếu nào")}</span>
              )}
            </div>
          </details>
          <div className="flex flex-col gap-1.5 border-t border-line pt-3 text-sm">
            <div className="flex justify-between">
              <span>{tx("Phòng chưa đặt")}</span>
              <b className={`num ${todo ? "text-d-dtd" : ""}`}>{todo}</b>
            </div>
            <div className="flex justify-between">
              <span>{tx("Có kiêng khem")}</span>
              <b className="num text-danger">{alg}</b>
            </div>
            <div className="flex justify-between">
              <span>{tx("Phòng trống")}</span>
              <b className="num">{empty.length}</b>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}

/** Một dòng bữa trong ô phòng ở chế độ Cả ngày. */
function MealLine({ label, m, locked }: { label: string; m: RoomMeal; locked: boolean }) {
  const t = useExtracted();
  const guests = m.guests.reduce((n, g) => n + g.quantity, 0);
  return (
    <span className="flex min-w-0 gap-1.5 text-sm leading-5">
      <span className="w-7 flex-none text-xs leading-5 font-bold text-muted">{label}</span>
      <span className={`min-w-0 flex-1 truncate ${m.patient ? "font-semibold" : locked ? "text-muted" : "font-bold text-d-dtd"} ${m.patient && !m.patient.onMenu ? "line-through" : ""}`}>
        {m.patient?.name ?? (locked ? t("Không đặt") : t("Chưa đặt"))}
      </span>
      {guests > 0 && <span className="num flex-none text-muted">+{guests}</span>}
    </span>
  );
}
