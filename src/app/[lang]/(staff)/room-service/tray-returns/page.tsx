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
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";
import { tr } from "@/i18n/server-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Thu khay · Phục vụ phòng") };
}

/** PVP03: thu khay. Mỗi phòng một hàng với 3 mức Hết, Một nửa, Ít; bỏ thừa thì chọn lý do. */
export default function TrayPage({ searchParams }: PageProps<"/[lang]/room-service/tray-returns">) {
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

async function Tray({ searchParams }: Pick<PageProps<"/[lang]/room-service/tray-returns">, "searchParams">) {
  await connection();
  await requireStaff("pvp");
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const sp = await searchParams;
  const now = new Date();
  const { dept, departments, hint, mine } = await pickDept(one(sp.departmentId));
  if (!dept) return <p className="p-6">{t("Chưa có khoa nào.")}</p>;
  const today = vnToday(now);
  const yesterday = addDays(today, -1);
  const last = lastServedMeal(now);
  const date = one(sp.date) === today || one(sp.date) === yesterday ? one(sp.date)! : last.date;
  const meal: Meal = MEALS.find((m) => m.meal === one(sp.meal) && isServed(date, m.meal, now))?.meal ?? (date === last.date ? last.meal : "TOI");
  // Số khay đã thu của từng bữa đã phát, hiện ngay trong thẻ bữa.
  const lists = await Promise.all(
    MEALS.map((m) => (isServed(date, m.meal, now) ? trayList(db, { departmentId: dept.id, date, meal: m.meal, now }) : null)),
  );
  const list = lists[MEALS.findIndex((m) => m.meal === meal)] ?? (await trayList(db, { departmentId: dept.id, date, meal, now }));
  const base = `/room-service/tray-returns?departmentId=${dept.id}`;

  return (
    <>
      <StaffBar
        area="pvp"
        title={<DeptPicker value={dept.id} departments={departments} hint={hint} mine={mine} />}
        meta={`${t("Thu khay")} · ${date.slice(8, 10)}/${date.slice(5, 7)}`}
        live={deptScopes(dept.id)}
      />
      <main className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col gap-3.5 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          {[yesterday, today].map((d, i) => (
            <Link key={d} href={`${base}&date=${d}`} className={`chip min-h-10 no-underline ${d === date ? "on" : ""}`}>
              {i === 0 ? t("Hôm qua") : t("Hôm nay")}
            </Link>
          ))}
        </div>
        <nav aria-label={t("Chọn bữa")} className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-surface p-1">
          {MEALS.map((m, i) => {
            const served = isServed(date, m.meal, now);
            const on = m.meal === meal;
            const l = lists[i];
            const cls = `flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl text-lg font-semibold no-underline ${on ? "bg-primary text-white" : served ? "text-ink" : "text-line"}`;
            return served ? (
              <Link key={m.meal} href={`${base}&date=${date}&meal=${m.meal}`} aria-current={on ? "page" : undefined} className={cls}>
                {mt.name(m.meal)}
                {l && l.rows.length > 0 && (
                  <small className={`num text-sm font-medium ${on ? "" : "text-muted"}`}>
                    {t("Đã thu {done}/{total}", { done: String(l.rows.filter((r) => r.level).length), total: String(l.rows.length) })}
                  </small>
                )}
              </Link>
            ) : (
              <span key={m.meal} className={cls} aria-disabled="true">
                {mt.name(m.meal)}
                <Icon name="clock" size={16} />
              </span>
            );
          })}
        </nav>
        {!list.served ? (
          <EmptyState icon="clock" title={t("{meal} chưa phát", { meal: mt.title(meal) })}>{t("Thu khay sau {at}", { at: vnTime(list.serveAt) })}</EmptyState>
        ) : list.rows.length === 0 ? (
          <EmptyState icon="list" title={t("Không có khay nào")}>{t("Bữa này khoa không có suất bệnh nhân")}</EmptyState>
        ) : (
          <TrayRows
            key={`${dept.id}-${date}-${meal}`}
            rows={list.rows}
            levels={EATEN_LEVELS.map((l) => ({ ...l, label: tr(locale, l.label) }))}
            reasons={TRAY_REASONS.map((r) => ({ code: r.code, label: tr(locale, r.label) }))}
          />
        )}
      </main>
    </>
  );
}
