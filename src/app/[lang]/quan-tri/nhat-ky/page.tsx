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

export const metadata: Metadata = { title: "Nhật ký hoạt động · Quản trị" };

/** Nhật ký hoạt động: xem lại ai làm gì, lúc nào, để truy vết khi có sự cố. Chỉ xem, không sửa được. */
export default function ActivityPage({ searchParams }: PageProps<"/[lang]/quan-tri/nhat-ky">) {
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

async function Body({ searchParams }: Pick<PageProps<"/[lang]/quan-tri/nhat-ky">, "searchParams">) {
  await connection();
  await requireStaff("admin");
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
          <h1 className="text-2xl font-semibold">Nhật ký hoạt động</h1>
          <span className="meta">Ai làm gì, lúc nào. Nhật ký chỉ ghi thêm, không ai sửa hay xóa được.</span>
        </div>
        <a href={`/quan-tri/nhat-ky/xuat?${filterQuery(f)}`} className="btn btn-ghost no-underline">
          <Icon name="file" />
          Xuất Excel
        </a>
      </div>

      <form method="get" className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className="meta">Từ ngày</span>
          <input type="date" name="tu" defaultValue={f.from} className="inp" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="meta">Đến ngày</span>
          <input type="date" name="den" defaultValue={f.to} className="inp" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="meta">Loại việc</span>
          <select name="loai" defaultValue={f.category ?? ""} className="inp">
            <option value="">Tất cả</option>
            {Object.entries(AUDIT_CATEGORY).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="meta">Phòng</span>
          <select name="phong" defaultValue={f.roomCode ?? ""} className="inp">
            <option value="">Tất cả</option>
            {rooms.map((r) => (
              <option key={r.code} value={r.code}>
                {r.code}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="meta">Người làm</span>
          <select name="nguoi" defaultValue={f.actorId ?? ""} className="inp">
            <option value="">Tất cả</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.displayName} ({a.username})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 lg:col-span-2">
          <span className="meta">Tìm</span>
          <input name="q" defaultValue={f.q ?? ""} placeholder="vd. Bệnh nhân A, Cơm gà, dd01" className="inp" />
        </label>
        <button type="submit" className="btn btn-pri self-end">
          <Icon name="search" />
          Lọc
        </button>
      </form>

      <p className="meta">
        {rows.length ? `${rows.length} thao tác` : "Không có thao tác nào"} từ {labelDay(f.from)} đến {labelDay(f.to)}.
        {truncated && ` Chỉ hiện ${ACTIVITY_LIMIT} thao tác mới nhất, hãy thu hẹp bộ lọc hoặc xuất Excel.`}
      </p>

      {rows.length ? (
        [...days].map(([day, list]) => (
          <section key={day} className="flex flex-col gap-2" aria-label={labelDay(day)}>
            <h2 className="text-[15px] font-semibold text-muted">{labelDay(day)}</h2>
            <ul className="card flex flex-col divide-y divide-line p-0">
              {list.map((r) => (
                <Row key={r.key} r={r} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <EmptyState icon="list" title="Không có thao tác nào khớp bộ lọc" />
      )}
    </AdminShell>
  );
}

function Row({ r }: { r: ActivityRow }) {
  const head = (
    <>
      <span className="num w-12 flex-none pt-0.5 text-[15px] text-muted">{vnTime(r.at)}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className={`pill ${CAT_PILL[r.category] ?? "pill-lock"}`}>{r.categoryLabel}</span>
          <span className="text-[15px]">{r.summary}</span>
        </span>
        <span className="meta">
          {r.actorName ?? ACTOR_ROLE_LABEL[r.actorRole] ?? r.actorRole}
          {r.actorName && r.actorName !== ACTOR_ROLE_LABEL[r.actorRole] && ` · ${ACTOR_ROLE_LABEL[r.actorRole] ?? r.actorRole}`}
          {r.roomCode && ` · Phòng ${r.roomCode}`}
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
        <ul className="mx-4 mb-3 ml-[76px] flex flex-col gap-1 rounded-xl bg-soft px-3 py-2 text-[14px]">
          {r.details.map((d, i) => (
            <li key={i} className="break-words">
              {d}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}
