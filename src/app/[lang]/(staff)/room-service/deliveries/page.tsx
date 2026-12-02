import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { deptScopes } from "@/server/live";
import { db } from "@/server/db";
import { DELIVERY_REASONS, canDeliver, currentDeliveryMeal, deliveryList } from "@/server/delivery";
import { MEALS } from "@/server/menu";
import { requireStaff } from "@/server/session";
import { vnTime } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { CardSkeleton, EmptyState } from "@/app/[lang]/_components/states";
import { Seg } from "@/app/[lang]/_components/seg";
import { pickDept } from "../date";
import { DeptPicker } from "../dept-picker";
import { Deliver } from "./deliver";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";
import { tr } from "@/i18n/server-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Giao suất · Phục vụ phòng") };
}

/** PVP06: giao suất trên xe. Mỗi phòng một hàng; bấm Đã giao, hoặc Không giao được kèm lý do (PVP06b). */
export default function DeliverPage({ searchParams }: PageProps<"/[lang]/room-service/deliveries">) {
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
      <DeliverScreen searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function DeliverScreen({ searchParams }: Pick<PageProps<"/[lang]/room-service/deliveries">, "searchParams">) {
  await connection();
  await requireStaff("pvp");
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const sp = await searchParams;
  const now = new Date();
  const { dept, departments, hint, mine } = await pickDept(one(sp.departmentId));
  if (!dept) return <p className="p-6">{t("Chưa có khoa nào.")}</p>;
  const cur = currentDeliveryMeal(now);
  const date = cur.date;
  const meal: Meal = MEALS.find((m) => m.meal === one(sp.meal))?.meal ?? cur.meal;
  // Tiến độ của cả ba bữa hôm nay, hiện ngay trên ô bữa.
  const lists = await Promise.all(MEALS.map((m) => deliveryList(db, { departmentId: dept.id, date, meal: m.meal, now })));
  const list = lists[MEALS.findIndex((m) => m.meal === meal)];
  const base = `/room-service/deliveries?departmentId=${dept.id}`;
  const dm = `${date.slice(8, 10)}/${date.slice(5, 7)}`;

  return (
    <>
      <StaffBar
        area="pvp"
        title={<DeptPicker value={dept.id} departments={departments} hint={hint} mine={mine} />}
        meta={t("Giao suất {meal} · {date}", { meal: mt.name(meal).toLowerCase(), date: dm })}
        live={deptScopes(dept.id)}
      />
      <main className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col gap-3.5 px-5 py-4">
        <Seg as="nav" aria-label={t("Chọn bữa")} className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-surface p-1" thumbClassName="bg-primary">
          {MEALS.map((m, i) => {
            const on = m.meal === meal;
            const rows = lists[i].rows;
            const done = rows.filter((r) => r.status === "DELIVERED").length;
            return (
              <Link
                key={m.meal}
                href={`${base}&meal=${m.meal}`}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl px-2 sm:flex-row sm:justify-between sm:gap-2.5 sm:px-4 text-lg font-semibold no-underline ${on ? "bg-primary text-white" : canDeliver(date, m.meal, now) ? "text-ink" : "text-muted"}`}
              >
                {mt.name(m.meal)}
                {rows.length > 0 && <small className={`num text-sm font-medium whitespace-nowrap ${on ? "" : "text-muted"}`}>{t("{done}/{total} đã giao", { done: String(done), total: String(rows.length) })}</small>}
              </Link>
            );
          })}
        </Seg>
        {list.rows.length === 0 ? (
          <EmptyState icon="list" title={t("Không có suất nào")}>{t("Bữa này khoa không có phiếu đặt")}</EmptyState>
        ) : (
          <Deliver
            key={`${dept.id}-${date}-${meal}`}
            rows={list.rows}
            open={list.open}
            opensAt={vnTime(list.opensAt)}
            reasons={DELIVERY_REASONS.map((r) => ({ code: r.code, label: tr(locale, r.label), short: tr(locale, r.short) }))}
          />
        )}
      </main>
    </>
  );
}
