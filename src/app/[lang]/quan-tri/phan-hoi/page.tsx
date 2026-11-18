import { Seg } from "@/app/[lang]/_components/seg";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { FeedbackStatus } from "@prisma/client";
import { db } from "@/server/db";
import { FEEDBACK_ROLE_LABEL, listFeedback, surveySummary, type FeedbackRole, type FeedbackRow } from "@/server/app-feedback";
import { requireStaff } from "@/server/session";
import { vnDayMonth, vnTime } from "@/server/time";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { EmptyState, CardSkeleton } from "@/app/[lang]/_components/states";
import { StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { AdminShell } from "../shell";
import { feedbackStatusAction } from "../actions";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Phản hồi app · Quản trị") };
}

/** Quản trị xem khảo sát trải nghiệm và báo lỗi từ bếp, điều dưỡng, phục vụ phòng, người nhà. */
export default function AppFeedbackPage({ searchParams }: PageProps<"/[lang]/quan-tri/phan-hoi">) {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="p-6">
            <CardSkeleton rows={5} />
          </div>
        </>
      }
    >
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const ROLES: FeedbackRole[] = ["NURSE", "PVP", "KITCHEN", "PATIENT", "ADMIN"];
const STATUS_PILL: Record<FeedbackStatus, string> = { NEW: "pill-off", SEEN: "pill-todo", DONE: "pill-lock" };
const when = (d: Date) => `${vnTime(d)} · ${vnDayMonth(d)}`;

async function Body({ searchParams }: Pick<PageProps<"/[lang]/quan-tri/phan-hoi">, "searchParams">) {
  await connection();
  await requireStaff("admin");
  const t = await getExtracted();
  const sp = await searchParams;
  const tab = one(sp.tab) === "loi" ? "loi" : "khao-sat";
  const role = ROLES.find((r) => r === one(sp.vai)) ?? null;
  const status = (["NEW", "SEEN", "DONE"] as const).find((s) => s === one(sp.tt)) ?? null;
  const newBugs = await db.appFeedback.count({ where: { kind: "BUG", status: "NEW" } });
  const href = (p: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ tab, vai: role ?? undefined, tt: status ?? undefined, ...p })) if (v) q.set(k, v);
    return `/quan-tri/phan-hoi?${q}`;
  };

  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("Phản hồi app")}</h1>
        <Seg as="nav" aria-label={t("Loại phản hồi")} className="flex gap-1 rounded-[14px] bg-soft p-1">
          {(
            [
              ["khao-sat", t("Khảo sát")],
              ["loi", newBugs ? t("Báo lỗi · {n, number} chưa xem", { n: newBugs }) : t("Báo lỗi")],
            ] as const
          ).map(([k, label]) => (
            <Link
              key={k}
              href={`/quan-tri/phan-hoi?tab=${k}`}
              aria-current={tab === k ? "page" : undefined}
              className={`flex min-h-11 items-center rounded-[11px] px-4 text-[15px] font-medium no-underline ${tab === k ? "bg-surface text-primary shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"}`}
            >
              {label}
            </Link>
          ))}
        </Seg>
      </div>
      {tab === "khao-sat" ? <Surveys role={role} href={href} /> : <Bugs role={role} status={status} href={href} />}
    </AdminShell>
  );
}

async function RoleFilter({ role, href, roles }: { role: FeedbackRole | null; href: (p: Record<string, string | undefined>) => string; roles: FeedbackRole[] }) {
  const t = await getExtracted();
  const locale = await getLocale();
  return (
    <div className="flex flex-wrap gap-2">
      <Link href={href({ vai: undefined })} className={`chip min-h-11 no-underline ${!role ? "on" : ""}`}>
        {t("Tất cả")}
      </Link>
      {roles.map((r) => (
        <Link key={r} href={href({ vai: r })} className={`chip min-h-11 no-underline ${role === r ? "on" : ""}`}>
          {tr(locale, FEEDBACK_ROLE_LABEL[r])}
        </Link>
      ))}
    </div>
  );
}

async function Surveys({ role, href }: { role: FeedbackRole | null; href: (p: Record<string, string | undefined>) => string }) {
  const [summary, rows] = await Promise.all([surveySummary(db), listFeedback(db, { kind: "SURVEY", role, take: 100 })]);
  const total = summary.reduce((s, r) => s + r.count, 0);
  const t = await getExtracted();
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  return (
    <>
      <p className="meta">
        {total ? t("{n, plural, other {# lượt}} trả lời.", { n: total }) : t("Chưa có ai trả lời.")}{" "}
        {t("Nhân viên được mời góp ý 2 ngày sau lần đầu dùng, rồi 14 ngày một lần. Người nhà được mời một lần, sau 1 ngày nằm viện.")}
      </p>
      <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-4">
        {summary.map((s) => {
          const top = Math.max(1, ...s.choices.map((c) => c.count));
          return (
            <section key={s.role} className="card flex flex-col gap-3 p-4" aria-label={x(FEEDBACK_ROLE_LABEL[s.role])}>
              <div className="flex items-baseline justify-between gap-2">
                <b className="text-base">{x(FEEDBACK_ROLE_LABEL[s.role])}</b>
                <span className="meta num">{t("{n, plural, other {# lượt}}", { n: s.count })}</span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="num text-[34px] leading-none font-bold">{s.avgStars ?? "–"}</span>
                <span aria-hidden className="text-2xl leading-none text-[#f5a623]">★</span>
                <span className="meta">{t("trung bình")}</span>
              </div>
              <div className="flex flex-col gap-1" aria-label={t("Số lượt theo số sao")}>
                {[5, 4, 3, 2, 1].map((n) => {
                  const c = s.stars[n - 1];
                  return (
                    <div key={n} className="flex items-center gap-2 text-[13px]">
                      <span className="num w-7 text-muted">{n}★</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-soft">
                        <span className="block h-full rounded-full bg-[#f5a623]" style={{ width: `${s.count ? (c / s.count) * 100 : 0}%` }} />
                      </span>
                      <span className="num w-6 text-right">{c}</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-col gap-1.5 border-t border-line pt-3">
                <span className="meta">{t("Việc cần làm tốt hơn")}</span>
                {s.choices.map((c) => (
                  <div key={c.label} className="flex flex-col gap-0.5 text-[14px]">
                    <span className="flex justify-between gap-2">
                      <span className="truncate">{x(c.label)}</span>
                      <b className="num">{c.count}</b>
                    </span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-soft">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${(c.count / top) * 100}%` }} />
                    </span>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <h2 className="mt-2 text-lg font-semibold">{t("Trả lời gần đây")}</h2>
      <RoleFilter role={role} href={href} roles={["NURSE", "PVP", "KITCHEN", "PATIENT"]} />
      {rows.length ? (
        <ul className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <li key={r.id} className="card flex flex-col gap-1.5 px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-[17px] leading-none text-[#f5a623]" aria-label={t("{n, plural, other {# sao}}", { n: r.stars ?? 0 })}>
                  {"★".repeat(r.stars ?? 0)}
                  <span className="text-line">{"★".repeat(5 - (r.stars ?? 0))}</span>
                </span>
                <span className="pill pill-todo">{x(FEEDBACK_ROLE_LABEL[r.role])}</span>
                <span className="meta">
                  {x(r.who)} · {when(r.createdAt)}
                </span>
              </div>
              {r.choiceLabel && <span className="text-[15px]">{t.rich("Cần tốt hơn: <b>{item}</b>", { item: x(r.choiceLabel), b: (c) => <b>{c}</b> })}</span>}
              {r.comment && <p className="text-[15px] whitespace-pre-line">“{r.comment}”</p>}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon="chat" title={t("Chưa có trả lời")} />
      )}
    </>
  );
}

async function Bugs({ role, status, href }: { role: FeedbackRole | null; status: FeedbackStatus | null; href: (p: Record<string, string | undefined>) => string }) {
  const rows = await listFeedback(db, { kind: "BUG", role, status });
  const t = await getExtracted();
  const label = { NEW: t("Chưa xem"), SEEN: t("Đã xem"), DONE: t("Đã xử lý") };
  return (
    <>
      <div className="flex flex-col gap-2.5">
        <RoleFilter role={role} href={href} roles={ROLES} />
        <div className="flex flex-wrap gap-2">
          <Link href={href({ tt: undefined })} className={`chip min-h-11 no-underline ${!status ? "on" : ""}`}>
            {t("Mọi trạng thái")}
          </Link>
          {(["NEW", "SEEN", "DONE"] as const).map((s) => (
            <Link key={s} href={href({ tt: s })} className={`chip min-h-11 no-underline ${status === s ? "on" : ""}`}>
              {label[s]}
            </Link>
          ))}
        </div>
      </div>
      {rows.length ? (
        <ul className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <BugRow key={r.id} r={r} />
          ))}
        </ul>
      ) : (
        <EmptyState icon="check" title={t("Không có báo lỗi nào")}>
          <p className="meta">{t("Nhân viên báo lỗi ở menu tài khoản (góc trên phải). Người nhà báo ở cuối trang đặt món.")}</p>
        </EmptyState>
      )}
    </>
  );
}

async function BugRow({ r }: { r: FeedbackRow }) {
  const t = await getExtracted();
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  const STATUS_LABEL = { NEW: t("Chưa xem"), SEEN: t("Đã xem"), DONE: t("Đã xử lý") };
  const next: { status: FeedbackStatus; label: string }[] =
    r.status === "NEW"
      ? [
          { status: "SEEN", label: t("Đã xem") },
          { status: "DONE", label: t("Đã xử lý") },
        ]
      : r.status === "SEEN"
        ? [{ status: "DONE", label: t("Đã xử lý") }]
        : [{ status: "NEW", label: t("Mở lại") }];
  return (
    <li className={`card flex flex-col gap-2 px-4 py-3 md:flex-row md:items-start md:gap-4 ${r.status === "NEW" ? "border-danger" : ""}`}>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={`pill ${STATUS_PILL[r.status]}`}>{STATUS_LABEL[r.status]}</span>
          <b className="text-base">{r.choiceLabel && x(r.choiceLabel)}</b>
          <span className="meta">
            {x(FEEDBACK_ROLE_LABEL[r.role])} · {x(r.who)} · {when(r.createdAt)}
          </span>
        </div>
        {r.comment && <p className="text-[15px] whitespace-pre-line">{r.comment}</p>}
        <span className="meta break-all">
          {t("Màn:")} <span className="num">{r.page || "?"}</span>
          {r.device && <> · {r.device}</>}
        </span>
      </div>
      <div className="flex flex-none gap-2">
        {next.map((n) => (
          <ActionForm key={n.status} action={feedbackStatusAction} notice="page">
            <input type="hidden" name="id" value={r.id} />
            <input type="hidden" name="status" value={n.status} />
            <SubmitButton variant={n.status === "DONE" ? "primary" : "secondary"} className="btn-sm">
              {n.label}
            </SubmitButton>
          </ActionForm>
        ))}
      </div>
    </li>
  );
}
