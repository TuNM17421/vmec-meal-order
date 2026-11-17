import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/app/_components/icons";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { PATIENT_DAYS_AHEAD, patientDay } from "@/server/patient";
import { requirePatient } from "@/server/patient-session";
import { addDays, labelDay, vnToday } from "@/server/time";
import { CardSkeleton } from "@/app/_components/states";
import { PatientHeader, PatientShell, vnd } from "../ui";

export const metadata: Metadata = { title: "Thực đơn tuần · Suất ăn tại phòng" };

/** BN07: thực đơn 7 ngày tới. Suất bệnh nhân chỉ hiện món hợp chế độ ăn; suất khách hiện giá. */
export default function MenuPage({ params, searchParams }: PageProps<"/phong/[ma]/thuc-don">) {
  return (
    <PatientShell>
      <Suspense fallback={<div className="p-5"><CardSkeleton rows={4} /></div>}>
        <Menu params={params} searchParams={searchParams} />
      </Suspense>
    </PatientShell>
  );
}

async function Menu({ params, searchParams }: Pick<PageProps<"/phong/[ma]/thuc-don">, "params" | "searchParams">) {
  await connection();
  const { ma } = await params;
  const patient = await requirePatient(ma);
  const guest = (await searchParams).xem === "khach";
  const base = `/phong/${ma}`;
  const today = vnToday();
  const dates = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const days = await Promise.all(
    dates.map(async (date) => ({ date, meals: await patientDay(db, { admissionId: patient.admissionId, dietCode: patient.dietCode, date }) })),
  );
  const lastWithMenu = days.findLastIndex((d) => d.meals.some((m) => m.dishes.length));
  const shown = days.slice(0, lastWithMenu + 1);
  const rest = days.slice(lastWithMenu + 1);
  const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  // Món thường trực giống nhau mọi ngày: nêu một lần ở cuối thay vì lặp từng bữa.
  const standingBy = new Map<string, Set<string>>();
  for (const d of shown)
    for (const m of d.meals)
      for (const x of guest ? m.guestDishes : m.dishes)
        if (x.standing && (guest || !x.unfit)) standingBy.set(m.label, (standingBy.get(m.label) ?? new Set()).add(x.name));

  return (
    <>
      <PatientHeader title="Thực đơn tuần" patient={patient} back={base} />
      <main className="flex flex-1 flex-col gap-3.5 px-5 py-3.5">
        <span className="meta num">
          {dm(dates[0])} đến {dm(dates[6])}
        </span>
        <nav className="grid grid-cols-2 gap-1 rounded-[14px] bg-soft p-1" aria-label="Loại suất">
          {[
            { on: !guest, href: `${base}/thuc-don`, label: "Suất bệnh nhân" },
            { on: guest, href: `${base}/thuc-don?xem=khach`, label: "Suất khách, có giá" },
          ].map((t) => (
            <Link
              key={t.label}
              href={t.href}
              aria-current={t.on ? "page" : undefined}
              className={`flex min-h-11 items-center justify-center rounded-[10px] text-[15px] font-semibold no-underline ${
                t.on ? "bg-surface text-ink shadow-[0_1px_2px_rgba(28,42,56,.15)]" : "text-muted"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>

        {shown.map((d, i) => {
          const hasMenu = d.meals.some((m) => m.dishes.length);
          const canOrder = i < PATIENT_DAYS_AHEAD && d.meals.some((m) => !m.locked && m.dishes.length);
          const closed = hasMenu && !canOrder && i < PATIENT_DAYS_AHEAD;
          const title = <h2 className="text-base font-bold">{d.date === today ? `Hôm nay ${dm(d.date)}` : labelDay(d.date)}</h2>;
          const meals =
            hasMenu &&
            d.meals.map((m) => {
              const list = (guest ? m.guestDishes : m.dishes.filter((x) => !x.unfit)).filter((x) => !x.standing);
              // Suất cơm hiện các thành phần, mỗi thành phần một dòng.
              const lines = list.flatMap((x) => (x.kind === "MAM" ? x.components : [x.name]));
              return (
                <div key={m.meal} className="grid grid-cols-[52px_minmax(0,1fr)] gap-2 border-t border-line py-2.5">
                  <span className="flex flex-col text-sm text-muted">
                    {m.label}
                    {guest && <span className="num text-xs">{vnd(m.guestPrice)}</span>}
                  </span>
                  {lines.length ? (
                    <ul className="flex flex-col gap-1 text-sm">
                      {lines.map((x) => (
                        <li key={x} className="min-w-0 [overflow-wrap:anywhere]">
                          {x}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-sm text-muted">{m.dishes.length ? "Không có món hợp chế độ ăn, hỏi điều dưỡng" : "Chưa có món"}</span>
                  )}
                </div>
              );
            });
          // Ngày đã chốt hết: thu gọn mặc định, chạm để xem lại món.
          if (closed) {
            return (
              <details key={d.date} className="card bg-soft px-4 py-1.5 [&[open]_.chev]:rotate-180">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-1 [&::-webkit-details-marker]:hidden">
                  {title}
                  <span className="flex items-center gap-1.5">
                    <span className="pill pill-lock">Đã chốt</span>
                    <Icon name="down" size={20} className="chev text-muted transition-transform" />
                  </span>
                </summary>
                {meals}
              </details>
            );
          }
          return (
            <section key={d.date} className={`card flex flex-col px-4 pt-1.5 pb-2 ${hasMenu ? "" : "border-dashed bg-soft"}`}>
              <div className="flex items-center justify-between gap-2 py-2">
                {title}
                {!hasMenu ? (
                  <span className="pill pill-lock">Bếp chưa đăng</span>
                ) : canOrder ? (
                  <Link href={`${base}?ngay=${d.date}`} className="btn btn-pri min-h-11 px-5 text-[15px]">
                    Đặt
                  </Link>
                ) : (
                  <span className="pill pill-lock">Chưa mở đặt</span>
                )}
              </div>
              {meals}
            </section>
          );
        })}
        {standingBy.size > 0 && (
          <section className="card flex flex-col gap-1.5 px-4 py-3 text-sm">
            <h2 className="text-base font-bold">Món luôn có</h2>
            {[...standingBy].map(([label, names]) => (
              <p key={label}>
                <span className="text-muted">{label === "Sáng" ? "Sáng" : `${label}, gọi thay suất cơm`}: </span>
                {[...names].join(", ")}
              </p>
            ))}
          </section>
        )}
        {rest.length > 0 && (
          <div className="card flex items-center justify-between border-dashed bg-soft px-4 py-3.5">
            <span className="text-base font-bold text-muted">
              {rest.length === 1 ? labelDay(rest[0].date) : `${labelDay(rest[0].date)} đến ${dm(rest[rest.length - 1].date)}`}
            </span>
            <span className="pill pill-lock">Bếp chưa đăng</span>
          </div>
        )}
      </main>
    </>
  );
}
