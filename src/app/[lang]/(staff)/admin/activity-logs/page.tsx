import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { AUDIT_CATEGORY } from "@/server/audit";
import { ACTIVITY_LIMIT, ACTOR_ROLE_LABEL, activityActors, listActivity, type ActivityRow } from "@/server/activity";
import { requireStaff } from "@/server/session";
import { labelDay, vnTime, vnToday } from "@/server/time";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton, EmptyState } from "@/app/[lang]/_components/states";
import { StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { AdminShell } from "../shell";
import { filterQuery, readFilter } from "./filters";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";
import { SIGNATURE_H, SIGNATURE_W } from "@/server/signature";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Nhật ký hoạt động · Quản trị") };
}

/** Nhật ký hoạt động: xem lại ai làm gì, lúc nào, để truy vết khi có sự cố. Chỉ xem, không sửa được. */
export default function ActivityPage({ searchParams }: PageProps<"/[lang]/admin/activity-logs">) {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="p-6">
            <CardSkeleton rows={6} />
          </div>
        </>
      }
    >
      <Body searchParams={searchParams} />
    </Suspense>
  );
}

const CAT_PILL: Record<string, string> = { ADMISSION: "pill-todo", ORDER: "pill-lock", MENU: "pill-warn", ACCOUNT: "pill-off", CONFIG: "pill-lock", LOGIN: "pill-lock" };

async function Body({ searchParams }: Pick<PageProps<"/[lang]/admin/activity-logs">, "searchParams">) {
  await connection();
  await requireStaff("admin");
  const t = await getExtracted();
  const locale = await getLocale();
  const f = readFilter(await searchParams);
  const [{ rows, truncated }, actors, rooms] = await Promise.all([
    listActivity(db, f),
    activityActors(db),
    db.room.findMany({ orderBy: { code: "asc" }, select: { code: true } }),
  ]);
  // Gom theo ngày (giờ VN) để dễ dò.
  const days = new Map<string, ActivityRow[]>();
  for (const r of rows) {
    const d = vnToday(r.at);
    days.set(d, [...(days.get(d) ?? []), r]);
  }

  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col">
          <h1 className="text-2xl font-semibold">{t("Nhật ký hoạt động")}</h1>
          <span className="meta">{t("Ai làm gì, lúc nào. Nhật ký chỉ ghi thêm, không ai sửa hay xóa được.")}</span>
        </div>
        <a href={`/api/v1/activity-logs/export?${filterQuery(f)}`} className="btn btn-ghost no-underline">
          <Icon name="file" />
          {t("Xuất Excel")}
        </a>
      </div>

      <form method="get" className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className="meta">{t("Từ ngày")}</span>
          <input type="date" name="from" defaultValue={f.from} className="inp" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="meta">{t("Đến ngày")}</span>
          <input type="date" name="to" defaultValue={f.to} className="inp" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="meta">{t("Loại việc")}</span>
          <select name="category" defaultValue={f.category ?? ""} className="inp">
            <option value="">{t("Tất cả")}</option>
            {Object.entries(AUDIT_CATEGORY).map(([k, v]) => (
              <option key={k} value={k}>
                {tr(locale, v)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="meta">{t("Phòng")}</span>
          <select name="room" defaultValue={f.roomCode ?? ""} className="inp">
            <option value="">{t("Tất cả")}</option>
            {rooms.map((r) => (
              <option key={r.code} value={r.code}>
                {r.code}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="meta">{t("Người làm")}</span>
          <select name="user" defaultValue={f.actorId ?? ""} className="inp">
            <option value="">{t("Tất cả")}</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.displayName} ({a.username})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 lg:col-span-2">
          <span className="meta">{t("Tìm")}</span>
          <input name="q" defaultValue={f.q ?? ""} placeholder={t("vd. Bệnh nhân A, Cơm gà, dd01")} className="inp" />
        </label>
        <button type="submit" className="btn btn-pri self-end">
          <Icon name="search" />
          {t("Lọc")}
        </button>
      </form>

      <p className="meta">
        {rows.length
          ? t("{n, plural, other {# thao tác}} từ {from} đến {to}.", { n: rows.length, from: labelDay(f.from, locale), to: labelDay(f.to, locale) })
          : t("Không có thao tác nào từ {from} đến {to}.", { from: labelDay(f.from, locale), to: labelDay(f.to, locale) })}
        {truncated && ` ${t("Chỉ hiện {n, number} thao tác mới nhất, hãy thu hẹp bộ lọc hoặc xuất Excel.", { n: ACTIVITY_LIMIT })}`}
      </p>

      {rows.length ? (
        [...days].map(([day, list]) => (
          <section key={day} className="flex flex-col gap-2" aria-label={labelDay(day, locale)}>
            <h2 className="text-base font-semibold text-muted">{labelDay(day, locale)}</h2>
            <ul className="card flex flex-col divide-y divide-line p-0">
              {list.map((r) => (
                <Row key={r.key} r={r} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <EmptyState icon="list" title={t("Không có thao tác nào khớp bộ lọc")} />
      )}
    </AdminShell>
  );
}

async function Row({ r }: { r: ActivityRow }) {
  const t = await getExtracted();
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  const role = ACTOR_ROLE_LABEL[r.actorRole] ? x(ACTOR_ROLE_LABEL[r.actorRole]) : r.actorRole;
  const head = (
    <>
      <span className="num w-12 flex-none pt-0.5 text-base text-muted">{vnTime(r.at)}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className={`pill ${CAT_PILL[r.category] ?? "pill-lock"}`}>{x(r.categoryLabel)}</span>
          <span className="text-base">{x(r.summary)}</span>
        </span>
        <span className="meta">
          {r.actorName ? x(r.actorName) : role}
          {r.actorName && r.actorName !== ACTOR_ROLE_LABEL[r.actorRole] && ` · ${role}`}
          {r.roomCode && ` · ${t("Phòng {code}", { code: r.roomCode })}`}
        </span>
      </span>
    </>
  );
  if (!r.details.length) return <li className="flex gap-3 px-4 py-3">{head}</li>;
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none gap-3 px-4 py-3 hover:bg-soft [&::-webkit-details-marker]:hidden">
          {head}
          <span className="flex-none self-center text-muted transition-transform group-open:rotate-180">
            <Icon name="down" size={18} />
          </span>
        </summary>
        <ul className="mx-4 mb-3 ml-[76px] flex flex-col gap-1 rounded-xl bg-soft px-3 py-2 text-sm">
          {r.details.map((d, i) => (
            <li key={i} className="break-words">
              {x(d)}
            </li>
          ))}
          {r.signature?.path && (
            <li>
              <svg
                viewBox={`0 0 ${SIGNATURE_W} ${SIGNATURE_H}`}
                role="img"
                aria-label={t("Chữ ký của {who}", { who: x(r.signature.signer) })}
                className="mt-1 h-[88px] w-auto max-w-full rounded-lg border border-line bg-surface"
              >
                <path d={r.signature.path} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </li>
          )}
        </ul>
      </details>
    </li>
  );
}
