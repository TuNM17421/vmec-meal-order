import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { RATING_TAGS, weeklyReport } from "@/server/feedback";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";
import { tr } from "@/i18n/server-text";
import { requireStaff } from "@/server/session";
import { addDays, mondayOf, vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { CardSkeleton, EmptyState } from "@/app/[lang]/_components/states";
import { Icon } from "@/app/[lang]/_components/icons";
import { PrintButton } from "@/app/[lang]/(staff)/nurse/print-button";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { aiEnabled } from "@/server/ai";
import { getWeekSummary, MIN_TRAYS } from "@/server/ai-summary";
import { weekSummaryAction } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Thu khay và phản hồi · Bếp") };
}

/** BEP05: báo cáo thu khay tuần cho bếp trưởng, kèm đánh giá của người bệnh và người nhà. */
export default function TrayReportPage({ searchParams }: PageProps<"/[lang]/kitchen/tray-returns">) {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="p-6">
            <CardSkeleton rows={4} />
          </div>
        </>
      }
    >
      <Report searchParams={searchParams} />
    </Suspense>
  );
}

const dm = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`;

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "pri" | "warn" }) {
  return (
    <div className="flex flex-col gap-1 rounded-ctl border border-line bg-surface px-4 py-3.5 print:border-ink">
      <span className="meta">{label}</span>
      <b className={`num text-3xl leading-[38px] ${tone === "pri" ? "text-primary" : tone === "warn" ? "text-d-dtd" : ""}`}>{value}</b>
    </div>
  );
}

async function Report({ searchParams }: Pick<PageProps<"/[lang]/kitchen/tray-returns">, "searchParams">) {
  await connection();
  await requireStaff("kitchen");
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const x = (s: string) => tr(locale, s);
  const nf = locale === "en" ? "en-US" : "vi-VN";
  const sp = await searchParams;
  const thisWeek = mondayOf(vnToday());
  const raw = typeof sp.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? mondayOf(sp.week) : thisWeek;
  const monday = raw > thisWeek ? thisWeek : raw;
  const [r, summary, ai] = await Promise.all([weeklyReport(db, { monday }), getWeekSummary(db, monday), aiEnabled(db)]);
  const enough = r.dishes.some((d) => d.collected >= MIN_TRAYS);
  // Món dưới 5 khay: ít dữ liệu, hiện mờ và xếp sau để không đứng đầu bảng vì một hai khay.
  const FEW = 5;
  const dishes = [...r.dishes].sort((a, b) => Number(a.collected < FEW) - Number(b.collected < FEW));
  const max = Math.max(1, ...dishes.filter((d) => d.collected >= FEW).map((d) => d.pctWaste));
  const tagLabel = new Map<string, boolean>(RATING_TAGS.map((g) => [g.code, g.good]));

  return (
    <>
      <div className="print:hidden">
        <StaffBar area="kitchen" live={["tat-ca"]} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-8 py-4 print:px-0">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-2xl font-semibold">
            {t("Thu khay tuần {from} đến {to}", { from: dm(r.monday), to: dm(r.sunday) })}
          </h1>
          <span className="meta">{t("Tỷ lệ suất bệnh nhân bị bỏ thừa từ một nửa trở lên, tính trên các bữa đã phát")}</span>
        </div>
        <div className="flex gap-2.5 print:hidden">
          <Link href={`/kitchen/tray-returns?week=${addDays(monday, -7)}`} className="btn btn-ghost btn-sm min-h-12 no-underline">
            <Icon name="left" size={20} />
            {t("Tuần trước")}
          </Link>
          {monday < thisWeek && (
            <Link href={`/kitchen/tray-returns?week=${addDays(monday, 7)}`} className="btn btn-ghost btn-sm min-h-12 no-underline">
              {t("Tuần sau")}
              <Icon name="right" size={20} />
            </Link>
          )}
          <div className="w-44">
            <PrintButton label={t("In báo cáo")} />
          </div>
        </div>
      </div>
      <main className="flex min-w-0 flex-1 flex-col gap-5 px-4 pb-8 md:px-8 print:px-0">
        {(summary || (ai && enough)) && (
          <section className="card flex flex-col gap-3 border-primary/40 px-5 py-4 print:border-ink">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                Tóm tắt tuần
                <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-0.5 text-sm font-semibold text-primary">
                  <Icon name="sparkle" size={14} />
                  AI gợi ý
                </span>
              </h2>
              {ai && enough && (
                <ActionForm action={weekSummaryAction} notice="page" className="print:hidden">
                  <input type="hidden" name="monday" value={monday} />
                  <SubmitButton variant="secondary" className="btn-sm min-h-11" pendingText="AI đang viết…">
                    {summary ? "Tạo lại" : "Tạo tóm tắt"}
                  </SubmitButton>
                </ActionForm>
              )}
            </div>
            {summary ? (
              <>
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-base leading-6">
                  {summary.content.bullets.map((b) => (
                    <li key={b.text}>{b.text}</li>
                  ))}
                </ul>
                {summary.content.actions.length > 0 && (
                  <div className="flex flex-col gap-1.5 rounded-xl bg-soft px-4 py-3">
                    <span className="text-sm font-semibold">Gợi ý cho bếp</span>
                    {summary.content.actions.map((a) => (
                      <span key={a.text} className="text-base">
                        {a.text}
                      </span>
                    ))}
                  </div>
                )}
                {ai && (
                  <Link href="/kitchen/menus/publish" className="flex items-center gap-1.5 self-start font-semibold print:hidden">
                    <Icon name="sparkle" size={16} />
                    {t("Nhờ AI soạn nháp thực đơn 2 tuần tới, tránh các món bị bỏ thừa và bị chê")}
                  </Link>
                )}
                <span className="meta">
                  Viết lúc {summary.createdAt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })}. Mỗi câu
                  đã được đối chiếu tên món và con số với bảng bên dưới; món dưới {MIN_TRAYS} khay không đưa vào. Số liệu thay đổi sau đó thì bấm Tạo lại.
                </span>
              </>
            ) : (
              <span className="meta">AI đọc bảng số liệu và nhận xét (không kèm mã phòng) rồi viết 3 đến 5 ý chính. Câu nào có số không khớp bảng sẽ bị bỏ.</span>
            )}
          </section>
        )}
        <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
          <Kpi label={t("Khay đã thu")} value={`${r.collected.toLocaleString(nf)}/${r.served.toLocaleString(nf)}`} />
          <Kpi label={t("Ăn hết")} value={`${r.pctAll}%`} tone="pri" />
          <Kpi label={t("Bỏ một nửa trở lên")} value={`${r.pctWaste}%`} tone={r.pctWaste >= 20 ? "warn" : undefined} />
          <Kpi label={t("Chưa ghi mức ăn")} value={`${r.pctMissing}%`} />
        </div>

        <section className="card px-4 pt-2 pb-3 md:px-6 print:border-ink">
          {/* Bảng 4 cột từ 1024px; máy tính bảng dọc dùng bố cục xếp chồng như điện thoại để cột thanh tỷ lệ không bị bóp mất. */}
          <div className="hidden gap-4 border-b lg:grid lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)_56px_minmax(0,320px)] print:grid print:grid-cols-[minmax(0,260px)_minmax(0,1fr)_56px_minmax(0,320px)] border-line py-2.5 text-sm font-semibold text-muted">
            <span>{t("Món")}</span>
            <span>{t("Tỷ lệ bỏ thừa")}</span>
            <span className="text-right">%</span>
            <span>{t("Lý do hay gặp")}</span>
          </div>
          {dishes.map((d) => (
            <div key={d.name} className={`${d.collected < FEW ? "opacity-55" : ""} grid grid-cols-[minmax(0,1fr)_56px] items-center gap-x-4 gap-y-2 lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)_56px_minmax(0,320px)] print:grid-cols-[minmax(0,260px)_minmax(0,1fr)_56px_minmax(0,320px)] lg:gap-4 border-b border-line py-3.5 last:border-0 break-inside-avoid`}>
              <span className="flex min-w-0 flex-col">
                <b className="truncate text-base" title={d.name}>
                  {x(d.name)}
                </b>
                <span className="meta num">
                  {t("{n, number}/{total, number} khay", { n: d.waste, total: d.collected })}{d.collected < FEW && ` · ${t("ít dữ liệu")}`}
                </span>
              </span>
              <div className="order-3 col-span-2 h-3.5 overflow-hidden rounded-full bg-soft lg:order-none lg:col-span-1 print:order-none print:col-span-1 print:border print:border-ink">
                <div className={`h-full rounded-full ${d.collected < FEW ? "bg-muted" : d.pctWaste >= 30 ? "bg-d-dtd" : "bg-primary"}`} style={{ width: `${Math.min(100, (d.pctWaste / max) * 100)}%` }} />
              </div>
              <b className="num order-2 text-right lg:order-none print:order-none">{d.pctWaste}%</b>
              <span className="order-4 col-span-2 flex min-w-0 flex-wrap gap-1.5 lg:order-none lg:col-span-1 print:order-none print:col-span-1">
                {d.reasons.length ? (
                  d.reasons.map((rs) => (
                    <span key={rs.label} className="pill pill-lock max-w-full truncate" title={x(rs.label)}>
                      {x(rs.label)} · {rs.count}
                    </span>
                  ))
                ) : (
                  <span className="meta">{d.waste ? t("Không ghi lý do") : t("Ăn hết")}</span>
                )}
              </span>
            </div>
          ))}
          {!r.dishes.length && (
            <EmptyState icon="list" title={t("Chưa có khay nào được thu trong tuần")}>
              {t("PVP ghi mức ăn ở màn Thu khay khi đi thu khay sau bữa")}
            </EmptyState>
          )}
        </section>

        <section className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)] break-before-page">
          <div className="card flex flex-col gap-3 p-5 print:border-ink">
            <h2 className="text-lg font-bold">{t("Đánh giá của người nhà")}</h2>
            {!r.ratings.count && <p className="meta">{t("Chưa có đánh giá")}</p>}
            {r.ratings.count > 0 && (
            <div className="flex items-baseline gap-2">
              <b className="num text-4xl leading-none">{r.ratings.average?.toLocaleString(nf) ?? "–"}</b>
              <span className="meta">{t("/ 5 sao · {n, plural, other {# lượt}}", { n: r.ratings.count })}</span>
            </div>
            )}
            {r.ratings.count > 0 && [5, 4, 3, 2, 1].map((s) => {
              const n = r.ratings.stars[s - 1];
              return (
                <div key={s} className="grid grid-cols-[44px_minmax(0,1fr)_32px] items-center gap-2 text-sm">
                  <span className="num">{t("{n, plural, other {# sao}}", { n: s })}</span>
                  <div className="h-2.5 overflow-hidden rounded-full bg-soft">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${r.ratings.count ? (n / r.ratings.count) * 100 : 0}%` }} />
                  </div>
                  <span className="num text-right">{n}</span>
                </div>
              );
            })}
            {r.ratings.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {r.ratings.tags.map((g) => (
                  <span key={g.code} className={`pill ${tagLabel.get(g.code) ? "" : "pill-warn"}`}>
                    {x(g.label)} · {g.count}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="card flex flex-col p-5 print:border-ink">
            <h2 className="text-lg font-bold">{t("Nhận xét gần đây")}</h2>
            {r.ratings.comments.length ? (
              <ul className="flex flex-col">
                {r.ratings.comments.map((c, i) => (
                  <li key={i} className="grid grid-cols-[minmax(64px,auto)_minmax(0,1fr)] gap-3 border-b border-line py-3 last:border-0 break-inside-avoid">
                    <b className="num text-lg">{c.roomCode}</b>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-base">{c.comment}</span>
                      <span className="meta">
                        {"★".repeat(c.stars)}
                        {"☆".repeat(5 - c.stars)} · {x(c.dish)} · {mt.name(c.meal)} {dm(c.date)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon="list" title={t("Chưa có nhận xét")}>
                {t("Người nhà đánh giá bữa ăn qua mã QR tại phòng")}
              </EmptyState>
            )}
          </div>
        </section>
      </main>
    </>
  );
}
