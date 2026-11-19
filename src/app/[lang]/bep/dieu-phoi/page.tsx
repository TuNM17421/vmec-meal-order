import { Seg } from "@/app/[lang]/_components/seg";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { nextOpenMeal } from "@/server/dashboard";
import { kitchenBoard } from "@/server/rounds";
import { requireStaff } from "@/server/session";
import { addDays, labelDay, vnTime, vnToday } from "@/server/time";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";
import { tr } from "@/i18n/server-text";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { DietBadge, dietStyle } from "@/app/[lang]/_components/diet";
import { Icon } from "@/app/[lang]/_components/icons";
import { AnimatedList } from "@/app/[lang]/_components/motion";
import { DateJump } from "./date-jump";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Bảng điều phối · Bếp") };
}

const MEAL_KEYS = ["SANG", "TRUA", "TOI"] as const;

/** BEP01: màn hình lớn trong bếp. Tổng suất theo món, theo chế độ ăn, lưu ý kiêng, phiếu đổi sau giờ chốt, phòng chưa đặt. */
export default function BoardPage({ searchParams }: PageProps<"/[lang]/bep/dieu-phoi">) {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="p-8">
            <CardSkeleton rows={4} />
          </div>
        </>
      }
    >
      <Board searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Board({ searchParams }: Pick<PageProps<"/[lang]/bep/dieu-phoi">, "searchParams">) {
  await connection();
  await requireStaff("kitchen");
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const x = (s: string) => tr(locale, s);
  const sp = await searchParams;
  const today = vnToday();
  const next = await nextOpenMeal(db);
  const rawDate = one(sp.ngay);
  const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : (next?.serviceDate ?? today);
  const meal: Meal = (["SANG", "TRUA", "TOI"] as const).find((m) => m === one(sp.bua)) ?? (date === next?.serviceDate ? next.meal : "SANG");
  const [b, range] = await Promise.all([
    kitchenBoard(db, { date, meal }),
    db.menuItem.aggregate({ _min: { serviceDate: true }, _max: { serviceDate: true } }),
  ]);
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);
  const now = new Date();
  const mins = Math.round((b.cutoffAt.getTime() - now.getTime()) / 60000);
  const left = mins >= 60 ? t("{h, number} giờ {m, number} phút", { h: Math.floor(mins / 60), m: mins % 60 }) : t("{m, number} phút", { m: mins });
  const base = `/bep/dieu-phoi?ngay=${date}`;
  const maxDiet = Math.max(1, ...b.diets.map((d) => d.count));

  return (
    <>
      <StaffBar area="kitchen" live={["tat-ca"]} />
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line bg-surface px-4 py-4 md:px-8">
        <div className="flex flex-wrap items-center gap-5">
          <h1 className="text-[32px] font-bold">
            {mt.title(meal)} · {labelDay(date, locale)}
          </h1>
          <Seg as="nav" className="flex gap-1 rounded-[14px] bg-soft p-1" aria-label={t("Chọn bữa")}>
            {MEAL_KEYS.map((m) => (
              <Link
                key={m}
                href={`${base}&bua=${m}`}
                aria-current={m === meal ? "page" : undefined}
                className={`flex min-h-14 items-center rounded-xl px-6 text-xl font-semibold no-underline ${m === meal ? "bg-surface text-ink shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"}`}
              >
                {mt.name(m)}
              </Link>
            ))}
          </Seg>
          <nav className="flex gap-1.5" aria-label={t("Chọn ngày")}>
            {[addDays(today, -1), today, addDays(today, 1)].map((d, i) => (
              <Link key={d} href={`/bep/dieu-phoi?ngay=${d}&bua=${meal}`} className={`chip min-h-12 no-underline ${d === date ? "on" : ""}`}>
                {[t("Hôm qua"), t("Hôm nay"), t("Ngày mai")][i]}
              </Link>
            ))}
            <DateJump value={date} meal={meal} min={iso(range._min.serviceDate)} max={iso(range._max.serviceDate)} />
          </nav>
          <span className={`pill num h-10 px-4 text-lg ${b.locked ? "pill-lock" : "pill-todo"}`}>
            {b.locked ? t("Đã chốt {time}", { time: vnTime(b.cutoffAt) }) : t("Chốt {time} · còn {left}", { time: vnTime(b.cutoffAt), left })}
          </span>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href={`/bep/dieu-phoi/in?ngay=${date}&bua=${meal}&loai=khach`} className="btn btn-ghost min-h-14 text-lg no-underline">
            {t("In bảng kê suất khách")}
          </Link>
          <Link href={`/bep/dieu-phoi/in?ngay=${date}&bua=${meal}&loai=phieu`} className="btn btn-pri min-h-14 text-lg no-underline">
            <Icon name="print" />
            {t("In phiếu tích món")}
          </Link>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-5 px-4 pt-5 pb-7 md:px-8">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Kpi label={t("Phòng đã đặt")} value={b.roomsOrdered} of={b.openAdmissions} />
          <Kpi label={t("Suất bệnh nhân")} value={b.totalPatient} tone="text-primary" />
          <Kpi label={t("Suất khách")} value={b.totalGuest} />
          <Kpi label={t("Đổi sau giờ chốt")} value={b.changed.length} tone={b.changed.length ? "text-d-dtd" : undefined} />
        </div>

        <div className="grid min-w-0 flex-1 grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,0.8fr)]">
          <section className="card flex flex-col gap-3.5 px-6 py-5">
            <h2 className="text-2xl font-bold">{t("Tổng theo món")}</h2>
            <div className="-mx-2 overflow-x-auto px-2">
              <table className="num w-full border-collapse">
              <thead>
                <tr className="text-base text-muted">
                  <th className="border-b-2 border-line px-3.5 py-2.5 text-left font-semibold">{t("Món")}</th>
                  <th className="border-b-2 border-line px-3.5 py-2.5 text-right font-semibold">{t("Bệnh nhân")}</th>
                  <th className="border-b-2 border-line px-3.5 py-2.5 text-right font-semibold">{t("Khách")}</th>
                  <th className="border-b-2 border-line px-3.5 py-2.5 text-right font-semibold">{t("Tổng")}</th>
                </tr>
              </thead>
              <tbody className="text-2xl">
                {b.dishes.map((d) => (
                  <tr key={d.name}>
                    <td className="border-b border-line px-3.5 py-3 text-left [overflow-wrap:anywhere]">
                      {x(d.name)}
                      {d.parts && d.parts.length > 0 && (
                        // Thành phần của suất cơm trong bữa, kèm số suất phải nấu.
                        <ul className="mt-1.5 flex flex-col gap-0.5 text-lg text-muted">
                          {d.parts.map((p) => (
                            <li key={p.name} className="flex justify-between gap-3">
                              <span className="[overflow-wrap:anywhere]">{x(p.name)}</span>
                              <b className="num flex-none text-ink">{p.count}</b>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="border-b border-line px-3.5 py-3 text-right align-top">{d.patient}</td>
                    <td className="border-b border-line px-3.5 py-3 text-right align-top">{d.guest}</td>
                    <td className="border-b border-line px-3.5 py-3 text-right align-top font-bold">{d.patient + d.guest}</td>
                  </tr>
                ))}
                {!b.dishes.length && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-lg text-muted">
                      {t("Chưa có phiếu nào cho bữa này")}
                    </td>
                  </tr>
                )}
              </tbody>
              {b.dishes.length > 0 && (
                <tfoot className="text-2xl font-bold">
                  <tr>
                    <td className="border-t-2 border-ink px-3.5 py-3 text-left">{t("Cộng")}</td>
                    <td className="border-t-2 border-ink px-3.5 py-3 text-right">{b.totalPatient}</td>
                    <td className="border-t-2 border-ink px-3.5 py-3 text-right">{b.totalGuest}</td>
                    <td className="border-t-2 border-ink px-3.5 py-3 text-right">{b.totalPatient + b.totalGuest}</td>
                  </tr>
                </tfoot>
              )}
            </table>
            </div>
            {b.choices.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <b className="text-base">{t("Đổi trong suất cơm (người bệnh tự chọn)")}</b>
                {b.choices.map((c) => (
                  <div key={c.code} className="flex items-baseline justify-between text-lg">
                    <span>
                      {x(c.label)} <span className="text-muted">{t("thay {item}", { item: x(c.instead).toLowerCase() })}</span>
                    </span>
                    <b className="num">{c.count}</b>
                  </div>
                ))}
              </div>
            )}
            {b.diets.length > 0 && (
              <div className="mt-auto flex flex-col gap-2.5 pt-2">
                <b className="text-base">{t("Suất bệnh nhân theo chế độ ăn")}</b>
                <div className="grid grid-cols-[170px_minmax(0,1fr)_40px] items-center gap-x-3 gap-y-2">
                  {b.diets.map((d) => (
                    <div key={d.code} className="contents">
                      <DietBadge code={d.code} name={d.name} large />
                      <div className={`h-3.5 rounded-full ${dietStyle(d.code).bar}`} style={{ width: `${Math.max(4, (d.count / maxDiet) * 100)}%` }} />
                      <span className="num text-right text-lg">{d.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <div className="flex min-h-0 flex-col gap-5">
            <section className={`card flex flex-col border-2 px-6 py-5 ${b.notes.length ? "border-danger" : "border-line"}`}>
              <div className="flex items-baseline justify-between">
                <h2 className={`text-2xl font-bold ${b.notes.length ? "text-danger" : ""}`}>{t("Lưu ý kiêng khem")}</h2>
                <span className={`num text-lg ${b.notes.length ? "text-danger" : "text-muted"}`}>{t("{n, plural, other {# suất}}", { n: b.notes.length })}</span>
              </div>
              {b.notes.slice(0, 8).map((n) => (
                // Hai cột: mã phòng | tên món ở trên, nhãn kiêng ở dưới. Tên món không bị nhãn ép co lại;
                // nhãn tự xuống dòng và luôn hiện đủ (không gom "+N"), vì đây là thông tin an toàn cho bếp.
                <div key={n.roomCode} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 border-b border-line py-3 last:border-0">
                  <b className="num min-w-14 text-[22px] leading-7">{n.roomCode}</b>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-lg leading-7 [overflow-wrap:anywhere]">
                      {x(n.dish)}
                      {n.note && <span className="meta block">{n.note}</span>}
                    </span>
                    {n.clash.length > 0 && (
                      <span className="flex items-start gap-1.5 text-base font-bold text-danger">
                        <Icon name="warn" size={20} className="mt-0.5 flex-none" />
                        <span>Trùng kiêng: {n.clash.join(" · ")}. Đổi món trong suất.</span>
                      </span>
                    )}
                    {n.maybe.length > 0 && (
                      <span className="flex items-start gap-1.5 text-[15px] font-semibold text-d-dtd">
                        <Icon name="warn" size={18} className="mt-0.5 flex-none" />
                        <span>{n.maybe.join(" · ")} (AI gợi ý)</span>
                      </span>
                    )}
                    {n.tags.length > 0 && (
                      <span className="flex flex-wrap gap-1.5">
                        {n.tags.map((tag) => (
                          <span key={tag} className="pill pill-warn">
                            {x(tag)}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                </div>
              ))}
              {b.notes.length > 8 && <span className="meta pt-2">{t("Còn {n, plural, other {# suất}} nữa trong phiếu tích món", { n: b.notes.length - 8 })}</span>}
              {!b.notes.length && <span className="meta pt-2">{t("Không có suất nào cần kiêng")}</span>}
            </section>
            <section className="card flex flex-col px-6 py-5">
              <h2 className="flex items-center gap-2 text-2xl font-bold">
                <Icon name="refresh" size={26} />
                {t("Đổi sau giờ chốt")}
              </h2>
              {/* Bảng tự tải lại 30 giây một lần: chỉ dòng mới trượt vào, phần còn lại đứng yên. */}
              <AnimatedList as="div" className="flex flex-col">
              {b.changed.slice(0, 6).map((c) => (
                <div key={`${c.roomCode}-${c.at.getTime()}`} className="flex items-center gap-3 border-b border-line py-3 last:border-0">
                  <b className="num min-w-14 shrink-0 text-[22px]">{c.roomCode}</b>
                  <span className="min-w-0 flex-1 text-lg [overflow-wrap:anywhere]">
                    {c.text === "Hủy" ? t("Hủy phiếu") : c.text.split(" · ").map(x).join(" · ")}
                    {c.reason && <span className="meta block">{t("Lý do: {reason}", { reason: x(c.reason) })}</span>}
                  </span>
                  <span className="meta num shrink-0">{vnTime(c.at)}</span>
                </div>
              ))}
              </AnimatedList>
              {!b.changed.length && <span className="meta pt-2">{t("Chưa có phiếu nào đổi sau giờ chốt")}</span>}
            </section>
          </div>

          <section
            className={`card flex flex-col self-start border-2 px-6 py-5 ${b.unordered.length ? "border-d-dtd bg-d-dtd-soft" : "border-dashed border-line"}`}
          >
            <div className="flex items-baseline justify-between">
              <h2 className={`text-2xl font-bold ${b.unordered.length ? "text-d-dtd" : ""}`}>{t("Chưa đặt")}</h2>
              <span className="num text-lg">{t("{n, plural, other {# phòng}}", { n: b.unordered.length })}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-4">
              {b.unordered.slice(0, 24).map((u) => (
                <div key={u.roomCode} className="flex flex-wrap items-baseline justify-between gap-x-2 border-b border-line py-2.5">
                  <b className="num text-xl">{u.roomCode}</b>
                  <span className="text-base text-muted">{u.department}</span>
                </div>
              ))}
            </div>
            {b.unordered.length > 24 && <span className="meta pt-2">{t("và {n, plural, other {# phòng}} khác", { n: b.unordered.length - 24 })}</span>}
            {b.unordered.length > 0 ? (
              <span className="flex items-start gap-1.5 pt-3 text-[15px]">
                <Icon name="warn" size={18} className="mt-0.5 shrink-0 text-d-dtd" />
                {b.locked
                  ? t("Không có suất mặc định. Các phòng này được đánh dấu ở màn Lấy yêu cầu và màn Điều dưỡng để đi hỏi và báo bếp nếu cần nấu thêm.")
                  : t("Không có suất mặc định. Các phòng này được đánh dấu ở màn Lấy yêu cầu và màn Điều dưỡng để đi hỏi.")}
              </span>
            ) : (
              <span className="meta pt-2">{t("Phòng nào cũng đã đặt")}</span>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Kpi({ label, value, of, tone }: { label: string; value: number; of?: number; tone?: string }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-line bg-surface px-5 py-4">
      <span className="text-base text-muted">{label}</span>
      <span className={`num text-[52px] leading-[56px] font-bold ${tone ?? "text-ink"}`}>
        {value}
        {of !== undefined && <span className="text-[28px] text-muted">/{of}</span>}
      </span>
    </div>
  );
}
