import { Seg } from "@/app/[lang]/_components/seg";
import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/app/[lang]/_components/icons";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { PATIENT_DAYS_AHEAD, patientDay } from "@/server/patient";
import { requirePatient } from "@/server/patient-session";
import { addDays, labelDay, vnToday } from "@/server/time";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { PatientHeader, PatientShell, vnd } from "../ui";
import type { Meal } from "@prisma/client";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Thực đơn tuần · Suất ăn tại phòng") };
}

/** BN07: thực đơn 7 ngày tới. Suất bệnh nhân hiện đủ món như màn đặt món, điều dưỡng và phục vụ phòng (món không hợp chế độ ăn có ghi chú); suất khách hiện giá. */
export default function MenuPage({ params, searchParams }: PageProps<"/[lang]/rooms/[code]/menu">) {
  return (
    <PatientShell>
      <Suspense fallback={<div className="p-5"><CardSkeleton rows={4} /></div>}>
        <Menu params={params} searchParams={searchParams} />
      </Suspense>
    </PatientShell>
  );
}

async function Menu({ params, searchParams }: Pick<PageProps<"/[lang]/rooms/[code]/menu">, "params" | "searchParams">) {
  await connection();
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const { code: ma } = await params;
  const patient = await requirePatient(ma);
  const guest = (await searchParams).view === "guest";
  const base = `/rooms/${ma}`;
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
  const standingBy = new Map<Meal, Map<string, boolean>>();
  for (const d of shown)
    for (const m of d.meals)
      for (const x of guest ? m.guestDishes : m.dishes)
        if (x.standing) standingBy.set(m.meal, (standingBy.get(m.meal) ?? new Map<string, boolean>()).set(x.name, !guest && x.unfit));

  return (
    <>
      <PatientHeader title={t("Thực đơn tuần")} patient={patient} back={base} />
      <main className="flex flex-1 flex-col gap-3.5 px-5 py-3.5">
        <span className="meta num">
          {t("{from} đến {to}", { from: dm(dates[0]), to: dm(dates[6]) })}
        </span>
        <Seg as="nav" className="grid grid-cols-2 seg" aria-label={t("Loại suất")}>
          {[
            { on: !guest, href: `${base}/menu`, label: t("Suất bệnh nhân") },
            { on: guest, href: `${base}/menu?view=guest`, label: t("Suất khách, có giá") },
          ].map((tab) => (
            <Link
              key={tab.label}
              href={tab.href}
              aria-current={tab.on ? "page" : undefined}
              className={`flex min-h-11 items-center justify-center rounded-[10px] text-base font-semibold no-underline ${
                tab.on ? "bg-surface text-ink shadow-thumb" : "text-muted"
              }`}
            >
              {tab.label}
            </Link>
          ))}
        </Seg>

        {shown.map((d, i) => {
          const hasMenu = d.meals.some((m) => m.dishes.length);
          const canOrder = i < PATIENT_DAYS_AHEAD && d.meals.some((m) => !m.locked && m.dishes.length);
          const closed = hasMenu && !canOrder && i < PATIENT_DAYS_AHEAD;
          const title = <h2 className="text-base font-bold">{d.date === today ? `${t("Hôm nay")} ${dm(d.date)}` : labelDay(d.date, locale)}</h2>;
          const meals =
            hasMenu &&
            d.meals.map((m) => {
              const list = (guest ? m.guestDishes : m.dishes).filter((x) => !x.standing);
              // Suất cơm hiện các thành phần, mỗi thành phần một dòng.
              const lines = list.flatMap((x) => (x.kind === "MAM" ? x.components : [x.name]).map((name) => ({ name, unfit: !guest && x.unfit })));
              return (
                <div key={m.meal} className="grid grid-cols-[minmax(52px,auto)_minmax(0,1fr)] gap-2 border-t border-line py-2.5">
                  <span className="flex flex-col text-sm text-muted">
                    {mt.name(m.meal)}
                    {guest && <span className="num text-xs">{vnd(m.guestPrice, locale)}</span>}
                  </span>
                  {lines.length ? (
                    <ul className="flex flex-col gap-1 text-sm">
                      {lines.map((x) => (
                        <li key={x.name} className={`min-w-0 [overflow-wrap:anywhere] ${x.unfit ? "text-muted" : ""}`}>
                          {x.name}
                          {x.unfit && <span className="text-danger"> · {t("Không hợp {diet}", { diet: patient.dietName })}</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-sm text-muted">{t("Chưa có món")}</span>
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
                    <span className="pill pill-lock">{t("Đã chốt")}</span>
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
                  <span className="pill pill-lock">{t("Bếp chưa đăng")}</span>
                ) : canOrder ? (
                  <Link href={`${base}?date=${d.date}`} className="btn btn-pri min-h-11 px-5 text-base">
                    {t("Đặt")}
                  </Link>
                ) : (
                  <span className="pill pill-lock">{t("Chưa mở đặt")}</span>
                )}
              </div>
              {meals}
            </section>
          );
        })}
        {standingBy.size > 0 && (
          <section className="card flex flex-col gap-1.5 px-4 py-3 text-sm">
            <h2 className="text-base font-bold">{t("Món luôn có")}</h2>
            {[...standingBy].map(([meal, names]) => (
              <p key={meal}>
                <span className="text-muted">{meal === "SANG" ? mt.name(meal) : t("{meal}, gọi thay suất cơm", { meal: mt.name(meal) })}: </span>
                {[...names].map(([name, unfit], i) => (
                  <span key={name}>
                    {i > 0 && ", "}
                    {name}
                    {unfit && <span className="text-danger"> ({t("Không hợp {diet}", { diet: patient.dietName })})</span>}
                  </span>
                ))}
              </p>
            ))}
          </section>
        )}
        {rest.length > 0 && (
          <div className="card flex items-center justify-between border-dashed bg-soft px-4 py-3.5">
            <span className="text-base font-bold text-muted">
              {rest.length === 1 ? labelDay(rest[0].date, locale) : t("{from} đến {to}", { from: labelDay(rest[0].date, locale), to: dm(rest[rest.length - 1].date) })}
            </span>
            <span className="pill pill-lock">{t("Bếp chưa đăng")}</span>
          </div>
        )}
      </main>
    </>
  );
}
