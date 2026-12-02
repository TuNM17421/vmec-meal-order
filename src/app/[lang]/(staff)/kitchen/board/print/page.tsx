import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { kitchenTickets } from "@/server/rounds";
import { requireStaff } from "@/server/session";
import { labelDay, vnTime, vnToday } from "@/server/time";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";
import { tr } from "@/i18n/server-text";
import { Icon } from "@/app/[lang]/_components/icons";
import { DietBadge } from "@/app/[lang]/_components/diet";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { PrintButton } from "@/app/[lang]/(staff)/nurse/print-button";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("In phiếu · Bếp") };
}

/**
 * In cho bếp: phiếu tích món (mỗi phòng một ô để cắt dán lên khay) hoặc bảng kê suất khách (tính viện phí).
 * ?type=tickets | guests
 */
export default function PrintPage({ searchParams }: PageProps<"/[lang]/kitchen/board/print">) {
  return (
    <Suspense fallback={<div className="p-8"><CardSkeleton rows={3} /></div>}>
      <Print searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Print({ searchParams }: Pick<PageProps<"/[lang]/kitchen/board/print">, "searchParams">) {
  await connection();
  const staff = await requireStaff("kitchen");
  const tx = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const x = (s: string) => tr(locale, s);
  const vnd = (n: number) => (locale === "en" ? `${n.toLocaleString("en-US")} VND` : `${n.toLocaleString("vi-VN")} đ`);
  const sp = await searchParams;
  const raw = one(sp.date);
  const date = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : vnToday();
  const meal: Meal = (["SANG", "TRUA", "TOI"] as const).find((m) => m === one(sp.meal)) ?? "TRUA";
  const guestsOnly = one(sp.type) === "guests";
  const tickets = await kitchenTickets(db, { date, meal });
  const label = mt.name(meal);
  const title = `${guestsOnly ? tx("Bảng kê suất khách") : tx("Phiếu tích món")} · ${mt.title(meal).toLowerCase()} · ${labelDay(date, locale)}`;
  const withGuests = tickets.filter((t) => t.guests.length);
  const total = withGuests.reduce((s, t) => s + t.guestTotal, 0);

  return (
    <div data-print-page className="flex flex-col gap-4 p-6 print:p-0">
      {/* Bản xem trên màn hình cũng ẩn thanh điều hướng trái để phiếu đủ cột như khi in. */}
      <style>{"@page { size: A4 portrait; margin: 10mm } body:has([data-print-page]) [data-side-nav] { display: none }"}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link href={`/kitchen/board?date=${date}&meal=${meal}`} className="btn btn-ghost btn-sm">
          <Icon name="left" size={20} />
          {tx("Quay lại")}
        </Link>
        <h1 className="flex-1 text-xl font-semibold">{title}</h1>
        <div className="w-40">
          <PrintButton label={tx("In")} />
        </div>
      </div>
      <p className="hidden text-sm print:block">
        {title} · {tx("in lúc {time} bởi {name}", { time: vnTime(new Date()), name: staff.displayName })}
      </p>

      {guestsOnly ? (
        <table className="num w-full max-w-[900px] border-collapse bg-surface text-base">
          <thead>
            <tr className="text-left text-sm text-muted">
              <th className="border-b-2 border-line px-3 py-2">{tx("Phòng")}</th>
              <th className="border-b-2 border-line px-3 py-2">{tx("Bệnh nhân")}</th>
              <th className="border-b-2 border-line px-3 py-2">{tx("Món khách")}</th>
              <th className="border-b-2 border-line px-3 py-2 text-right">{tx("SL")}</th>
              <th className="border-b-2 border-line px-3 py-2 text-right">{tx("Đơn giá")}</th>
              <th className="border-b-2 border-line px-3 py-2 text-right">{tx("Thành tiền")}</th>
            </tr>
          </thead>
          <tbody>
            {withGuests.flatMap((t) =>
              t.guests.map((g, i) => (
                <tr key={`${t.orderId}-${i}`} className="break-inside-avoid">
                  <td className="border-b border-line px-3 py-2 font-bold">{i === 0 ? t.roomCode : ""}</td>
                  <td className="border-b border-line px-3 py-2">{i === 0 ? t.label : ""}</td>
                  <td className="border-b border-line px-3 py-2">{x(g.name)}</td>
                  <td className="border-b border-line px-3 py-2 text-right">{g.quantity}</td>
                  <td className="border-b border-line px-3 py-2 text-right">{vnd(g.price)}</td>
                  <td className="border-b border-line px-3 py-2 text-right">{vnd(g.total)}</td>
                </tr>
              )),
            )}
            {!withGuests.length && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-muted">
                  {tx("Bữa này không có suất khách")}
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="font-bold">
              <td colSpan={3} className="border-t-2 border-ink px-3 py-2">
                {tx("Cộng {n, plural, other {# phòng}}", { n: withGuests.length })}
              </td>
              <td className="border-t-2 border-ink px-3 py-2 text-right">{withGuests.reduce((s, t) => s + t.guests.reduce((n, g) => n + g.quantity, 0), 0)}</td>
              <td className="border-t-2 border-ink" />
              <td className="border-t-2 border-ink px-3 py-2 text-right">{vnd(total)}</td>
            </tr>
          </tfoot>
        </table>
      ) : (
        <div className="flex flex-col gap-4 print:gap-2">
          {groupByDept(tickets).map(([dept, list]) => (
          <section key={dept} className="flex flex-col gap-2 break-inside-avoid-page">
          <h2 className="text-lg font-bold print:text-base">
            {dept} · {tx("{n, plural, other {# phiếu}}", { n: list.length })}
          </h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 print:grid-cols-3 print:gap-0">
          {list.map((t) => (
            <section key={t.orderId} className="flex min-w-0 break-inside-avoid flex-col gap-1.5 rounded-lg border border-line bg-surface p-3 print:rounded-none print:border-dashed print:border-ink">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <b className="num text-xl">{t.roomCode}</b>
                <span className="meta text-right">{label} · {date.slice(8, 10)}/{date.slice(5, 7)}</span>
              </div>
              <span className="meta -mt-1 truncate">{t.department}</span>
              <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                <DietBadge code={t.dietCode} name={t.dietName} />
                <span className="meta min-w-0 truncate" title={t.label}>{t.label}</span>
              </div>
              <span className="flex items-start gap-2 text-base font-semibold [overflow-wrap:anywhere]">
                <span aria-hidden className="mt-0.5 size-4 flex-none rounded border-2 border-ink" />
                {t.patient ? x(t.patient.name) : tx("Không có suất bệnh nhân")}
              </span>
              {t.patient?.choices.map((c) => (
                <span key={c} className="flex items-start gap-2 pl-6 text-sm [overflow-wrap:anywhere]">
                  <span aria-hidden className="mt-0.5 size-4 flex-none rounded border-2 border-ink" />
                  {x(c)}
                </span>
              ))}
              {t.patient && t.patient.restrictions.length > 0 && (
                // In đen trắng vẫn nổi: chữ đậm có "KIÊNG:" đứng trước, không dựa vào màu.
                <span className="text-sm font-extrabold text-danger uppercase [overflow-wrap:anywhere] print:text-ink">
                  {tx("KIÊNG: {items}", { items: t.patient.restrictions.map((r) => x(r).replace(/^(Kiêng|Avoid)\s+/i, "")).join(", ") })}
                </span>
              )}
              {t.patient?.note && <span className="text-sm [overflow-wrap:anywhere]">{tx("Ghi chú: {note}", { note: t.patient.note })}</span>}
              {t.guests.map((g, i) => (
                <span key={i} className="flex items-start gap-2 text-sm [overflow-wrap:anywhere]">
                  <span aria-hidden className="mt-0.5 size-4 flex-none rounded border-2 border-ink" />
                  {tx("Khách: {name} × {n, number}", { name: x(g.name), n: g.quantity })}
                </span>
              ))}
            </section>
          ))}
          </div>
          </section>
          ))}
          {!tickets.length && <p className="meta">{tx("Chưa có phiếu nào cho bữa này.")}</p>}
        </div>
      )}
    </div>
  );
}

/** Gom phiếu theo khoa (đã xếp theo tầng, khoa, phòng) để chia xe đẩy. */
function groupByDept<T extends { department: string }>(list: T[]): [string, T[]][] {
  const out = new Map<string, T[]>();
  for (const t of list) out.set(t.department, [...(out.get(t.department) ?? []), t]);
  return [...out.entries()];
}
