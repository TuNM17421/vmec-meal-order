import type { Metadata } from "next";
import Link from "next/link";
import { deptScopes } from "@/server/live";
import { pickDept } from "@/app/[lang]/(staff)/room-service/date";
import { DeptPicker } from "@/app/[lang]/(staff)/room-service/dept-picker";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { kitchenSummary } from "@/server/orders";
import { nextOpenMeal, wardDashboard } from "@/server/dashboard";
import { canAccess } from "@/server/auth";
import { getMealConfig } from "@/server/admin";
import { activeNav, NAV_GROUPS } from "@/server/nav-model";
import type { WardTodo } from "@/server/dashboard";
import { requireStaff } from "@/server/session";
import { toServiceDate, vnDayMonth, vnToday } from "@/server/time";
import { ROLE_LABEL, StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { Icon, type IconName } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { useExtracted, useLocale } from "next-intl";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Trang chủ · Suất ăn nội trú") };
}

type SP = PageProps<"/[lang]">["searchParams"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** NV02: trang chủ sau đăng nhập. Số liệu hôm nay, lối vào từng màn, việc cần xử lý. */
export default function Home({ searchParams }: PageProps<"/[lang]">) {
  return (
    <>
      <Suspense fallback={<StaffBarSkeleton />}>
        <HomeBar searchParams={searchParams} />
      </Suspense>
      <main className="mx-auto flex w-full max-w-[1180px] flex-1 flex-col gap-6 px-6 py-6">
        <Suspense fallback={<CardSkeleton rows={3} />}>
          <Dashboard searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

function Kpi({ label, value, tone, href }: { label: string; value: number | string; tone?: "warn" | "pri"; href?: string }) {
  const body = (
    <>
      <span className="meta">{label}</span>
      <b className={`num text-3xl leading-[38px] ${tone === "warn" ? "text-d-dtd" : tone === "pri" ? "text-primary" : "text-ink"}`}>{value}</b>
    </>
  );
  const cls = `flex flex-col gap-1 rounded-ctl bg-surface px-4 py-3.5 text-ink no-underline ${
    tone === "warn" ? "border-2 border-d-dtd" : "border border-line"
  }`;
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function Tile({ href, icon, title, sub }: { href: string; icon: IconName; title: string; sub: string }) {
  return (
    <Link
      href={href}
      className="flex min-h-[132px] flex-col gap-2.5 rounded-2xl border-[1.5px] border-line bg-surface p-5 text-ink no-underline hover:border-primary"
    >
      <span className="text-primary">
        <Icon name={icon} size={32} />
      </span>
      <b className="text-lg">{title}</b>
      <span className="meta">{sub}</span>
    </Link>
  );
}

/**
 * Thanh trên của Trang chủ: Điều dưỡng, PVP và Quản trị chọn khoa ở cùng ô như các màn khác (nhớ khoa khi chuyển màn);
 * Bếp giữ tên "Bếp trung tâm". Không lặp "Suất ăn nội trú" vì thanh trái đã có.
 */
async function HomeBar({ searchParams }: { searchParams: SP }) {
  await connection();
  const t = await getExtracted();
  const staff = await requireStaff();
  if (staff.role === "KITCHEN") return <StaffBar live={["tat-ca"]} />;
  // Quản trị: ô chọn khoa chỉ ở các màn nhóm Khoa; Trang chủ dùng khoa đã chọn lần trước cho thẻ Khoa.
  if (staff.role === "ADMIN") return <StaffBar title={t("Trang chủ")} live={["tat-ca"]} />;
  const { dept, departments, hint, mine } = await pickDept(one((await searchParams).departmentId));
  return <StaffBar title={dept ? <DeptPicker value={dept.id} departments={departments} hint={hint} mine={mine} /> : t("Trang chủ")} live={dept ? deptScopes(dept.id) : ["tat-ca"]} />;
}

/** Màn bị chặn vì vai trò không có quyền (session.ts chuyển về đây kèm ?blocked=). */
function Blocked({ role, path }: { role: keyof typeof ROLE_LABEL; path: string }) {
  const t = useExtracted();
  const locale = useLocale();
  const key = activeNav(NAV_GROUPS, path);
  const item = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.key === key);
  return (
    <div role="alert" className="flex items-start gap-3 rounded-ctl border border-d-dtd bg-warn-soft px-4 py-3 text-base text-ink">
      <span className="text-d-dtd">
        <Icon name="lock" size={22} />
      </span>
      <span>
        {t.rich("Tài khoản {role} không mở được màn <b>{screen}</b>. Cần dùng màn này thì nhờ quản trị đổi vai trò.", {
          role: tr(locale, ROLE_LABEL[role]),
          screen: item ? tr(locale, item.label) : path,
          b: (c) => <b>{c}</b>,
        })}
      </span>
    </div>
  );
}

async function Dashboard({ searchParams }: { searchParams: SP }) {
  await connection();
  const t = await getExtracted();
  const mt = await getMealText();
  const staff = await requireStaff();
  const sp = await searchParams;
  const khoa = one(sp.departmentId);
  const blocked = one(sp.blocked);
  const today = vnToday();
  const next = await nextOpenMeal(db);
  const nurse = canAccess(staff.role, "nurse");
  const kitchen = canAccess(staff.role, "kitchen");
  const pvp = staff.role === "PVP";

  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="num text-2xl font-semibold">{t("Hôm nay")} · {vnDayMonth(toServiceDate(today))}</h1>
        {next && (
          <span className="inline-flex items-center gap-2 text-base text-muted">
            <Icon name="clock" size={20} />
            {t.rich("Chốt {meal} lúc <b>{time}</b>", {
              meal: `${mt.name(next.meal).toLowerCase()} ${vnDayMonth(toServiceDate(next.serviceDate))}`,
              time: next.time,
              b: (c) => <b className="num text-ink">{c}</b>,
            })}
          </span>
        )}
      </div>
      {blocked?.startsWith("/") && <Blocked role={staff.role} path={blocked} />}
      {staff.role === "ADMIN" ? (
        <>
          <AdminHome />
          {/* Quản trị ít khi cần số của khoa và bếp: thu thành hai thẻ, mở ra khi cần. */}
          <Fold title={t("Khoa")} sub={t("Phòng chưa đặt, phiếu cần chọn lại món, phòng trống")}>
            <NurseHome khoa={khoa} />
          </Fold>
          <Fold title={t("Bếp")} sub={t("Suất bữa sắp chốt, thực đơn, danh mục món")}>
            <KitchenHome />
          </Fold>
        </>
      ) : (
        <>
          {nurse && <NurseHome khoa={khoa} />}
          {kitchen && <KitchenHome />}
          {pvp && <PvpHome khoa={khoa} />}
        </>
      )}
    </>
  );
}

async function NurseHome({ khoa }: { khoa?: string }) {
  const { dept } = await pickDept(khoa);
  if (!dept) return null;
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const d = await wardDashboard(db, { departmentId: dept.id });
  const nextName = d.next ? (locale === "en" ? mt.name(d.next.meal).toLowerCase() : `bữa ${mt.name(d.next.meal).toLowerCase()}`) : "";
  const base = `/nurse?departmentId=${dept.id}`;
  const firstEmpty = await db.room.findFirst({
    where: { departmentId: dept.id, admissions: { none: { dischargedAt: null } } },
    orderBy: { code: "asc" },
  });
  return (
    <section className="flex flex-col gap-5" aria-label={t("Điều dưỡng")}>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <Kpi label={d.next ? t("Phòng chưa đặt {meal}", { meal: nextName }) : t("Phòng chưa đặt")} value={d.notOrdered} href={base} />
        <Kpi label={t("Phiếu cần chọn lại món")} value={d.needsReview} tone={d.needsReview ? "warn" : undefined} href={base} />
        <Kpi label={t("Phòng trống")} value={d.empty} href={base} />
        <Kpi label={t("Ra viện hôm nay")} value={d.leavingToday} href={base} />
      </div>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <Tile href={base} icon="bed" title={t("Danh sách phòng")} sub={t("{n, number} BN · {empty, number} trống", { n: d.total - d.empty, empty: d.empty })} />
        <Tile
          href={firstEmpty ? `${base}&room=${firstEmpty.id}&screen=admit` : base}
          icon="plus"
          title={t("Nhận bệnh nhân")}
          sub={firstEmpty ? t("Phòng trống gần nhất {code}", { code: firstEmpty.code }) : t("Khoa đã đủ người")}
        />
        <Tile href={`${base}&screen=code`} icon="key" title={t("Mã đặt món")} sub={t("Xem, in, cấp lại mã 4 số")} />
        <Tile href={`${base}&screen=discharge`} icon="exit" title={t("Hủy giúp khi ra viện")} sub={t("Khi người bệnh nhờ hủy bữa")} />
      </div>
      <div className="card p-5">
        <h3 className="text-lg font-semibold">{t("Cần xử lý")}</h3>
        {d.todo.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <span className="text-muted">
              <Icon name="check" size={40} />
            </span>
            <b className="text-lg">{t("Không có việc tồn")}</b>
            <span className="meta">{t("Không phiếu nào cần chọn lại món, không mã nào bị khóa")}</span>
          </div>
        ) : (
          <ul className="mt-2 flex flex-col">
            {byRoom(d.todo).map((g) => (
              <li key={g[0].roomId} className="border-b border-line last:border-0">
                <Link
                  href={`${base}&room=${g[0].roomId}${g[0].pill === "Hủy muộn" ? "&screen=discharge" : g[0].pill === "Khóa mã" ? "&screen=code" : ""}`}
                  className="grid min-h-14 grid-cols-[minmax(64px,auto)_minmax(0,1fr)_auto] items-center gap-3 py-2 text-ink no-underline hover:bg-soft"
                >
                  <b className="num text-lg">{g[0].roomCode}</b>
                  <span className="flex flex-col gap-0.5 text-base">
                    {g.map((x, i) => (
                      <span key={i}>{tr(locale, x.text)}</span>
                    ))}
                  </span>
                  <span className="flex flex-wrap justify-end gap-1.5">
                    {[...new Map(g.map((x) => [x.pill, x])).values()].map((x) => (
                      <span key={x.pill} className={`pill ${x.tone === "warn" ? "pill-warn" : x.tone === "off" ? "pill-off" : "pill-lock"}`}>
                        {tr(locale, x.pill)}
                      </span>
                    ))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

async function KitchenHome() {
  const t = await getExtracted();
  const mt = await getMealText();
  const next = await nextOpenMeal(db);
  const [summary, review] = await Promise.all([
    next ? kitchenSummary(db, { serviceDate: next.serviceDate, meal: next.meal }) : null,
    db.mealOrder.count({ where: { status: "OPEN", needsReview: true, serviceDate: { gte: toServiceDate(vnToday()) } } }),
  ]);
  return (
    <section className="flex flex-col gap-5" aria-label={t("Bếp")}>
      {summary && next && (
        <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
          <Kpi
            label={t("Phòng đã đặt {meal}", { meal: `${mt.name(next.meal).toLowerCase()} ${vnDayMonth(toServiceDate(next.serviceDate))}` })}
            value={`${summary.roomsOrdered}/${summary.openAdmissions}`}
            tone="pri"
          />
          <Kpi label={t("Suất bệnh nhân")} value={summary.totalPatient} />
          <Kpi label={t("Suất khách")} value={summary.totalGuest} />
          <Kpi label={t("Phiếu cần chọn lại món")} value={review} tone={review ? "warn" : undefined} href={review ? "/kitchen/reselections" : undefined} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <Tile href="/kitchen/board" icon="clock" title={t("Bảng điều phối")} sub={t("Tổng suất, kiêng khem, in phiếu · số trên thanh trái là phiếu đổi sau giờ chốt")} />
        <Tile href="/kitchen/menus" icon="list" title={t("Thực đơn tuần")} sub={t("Sửa tay từng bữa")} />
        <Tile href="/kitchen/menus/publish" icon="upload" title={t("Đăng thực đơn")} sub={t("Từ file Excel, kèm ảnh món")} />
        <Tile href="/kitchen/dishes" icon="file" title={t("Danh mục món")} sub={t("Tên, ảnh, chế độ ăn, thành phần")} />
        <Tile href="/kitchen/tray-returns" icon="check" title={t("Thu khay và phản hồi")} sub={t("Món bị bỏ thừa, đánh giá của người nhà")} />
      </div>
    </section>
  );
}

async function PvpHome({ khoa }: { khoa?: string }) {
  const { dept } = await pickDept(khoa);
  if (!dept) return null;
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const d = await wardDashboard(db, { departmentId: dept.id });
  const nextName = d.next ? (locale === "en" ? mt.name(d.next.meal).toLowerCase() : `bữa ${mt.name(d.next.meal).toLowerCase()}`) : "";
  const q = `?departmentId=${dept.id}`;
  return (
    <section className="flex flex-col gap-5" aria-label={t("Phục vụ phòng")}>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3">
        <Kpi label={d.next ? t("Phòng chưa đặt {meal}", { meal: nextName }) : t("Phòng chưa đặt")} value={d.notOrdered} tone={d.notOrdered ? "pri" : undefined} href={`/room-service/rounds${q}`} />
        <Kpi label={t("Phiếu cần chọn lại món")} value={d.needsReview} tone={d.needsReview ? "warn" : undefined} href={`/room-service/rounds${q}`} />
        <Kpi label={t("Phòng trống")} value={d.empty} href={`/room-service${q}`} />
      </div>
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <Tile href={`/room-service/rounds${q}`} icon="bed" title={t("Lấy yêu cầu")} sub={t("Hỏi phòng chưa đặt, phiếu cần chọn lại")} />
        <Tile href={`/room-service/deliveries${q}`} icon="cart" title={t("Giao suất")} sub={t("Đánh dấu từng phòng đã nhận khay")} />
        <Tile href={`/room-service${q}`} icon="grid" title={t("Tổng quan khoa")} sub={t("Món từng phòng theo bữa")} />
        <Tile href={`/room-service/tray-returns${q}`} icon="check" title={t("Thu khay")} sub={t("Ghi mức ăn từng khay sau bữa")} />
      </div>
    </section>
  );
}

/** Gom việc cùng phòng thành một dòng, giữ thứ tự ưu tiên của phòng xuất hiện đầu tiên. */
function byRoom(todo: WardTodo[]): WardTodo[][] {
  const m = new Map<number, WardTodo[]>();
  for (const t of todo) m.set(t.roomId, [...(m.get(t.roomId) ?? []), t]);
  return [...m.values()];
}

function Fold({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <details className="card group">
      <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 px-5 [&::-webkit-details-marker]:hidden">
        <span className="flex flex-col">
          <b className="text-xl">{title}</b>
          <span className="meta">{sub}</span>
        </span>
        <Icon name="down" size={22} className="text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-line p-5">{children}</div>
    </details>
  );
}

/** Ô lối tắt kèm số: viền cam khi có việc cần làm. */
function AdminTile({ href, icon, title, value, sub, todo }: { href: string; icon: IconName; title: string; value: React.ReactNode; sub: string; todo: boolean }) {
  return (
    <Link
      href={href}
      className={`flex min-h-[150px] flex-col gap-2 rounded-2xl bg-surface p-5 text-ink no-underline hover:border-primary ${todo ? "border-2 border-d-dtd" : "border-[1.5px] border-line"}`}
    >
      <span className="flex items-center gap-2.5">
        <span className="text-primary">
          <Icon name={icon} size={28} />
        </span>
        <b className="text-lg">{title}</b>
      </span>
      <span className="num text-lg leading-7 font-semibold">{value}</span>
      <span className="meta mt-auto">{sub}</span>
    </Link>
  );
}

/** Quản trị: một hàng ba ô bấm được (số kèm lối tắt); số của khoa và bếp nằm trong hai thẻ thu gọn bên dưới. */
async function AdminHome() {
  const t = await getExtracted();
  const mt = await getMealText();
  const [staff, locked, unprinted, meals] = await Promise.all([
    db.staffUser.count({ where: { active: true } }),
    db.staffUser.count({ where: { active: true, lockedUntil: { gt: new Date() } } }),
    db.room.count({ where: { qrPrintedAt: null, active: true } }),
    getMealConfig(db),
  ]);
  return (
    <section className="grid gap-3.5 md:grid-cols-3" aria-label={t("Quản trị")}>
      <AdminTile
        href={locked ? "/admin/accounts?filter=locked" : "/admin/accounts"}
        icon="user"
        title={t("Tài khoản")}
        value={
          <>
            {t("{n, number} đang hoạt động", { n: staff })}
            {locked > 0 && <span className="text-d-dtd"> · {t("{n, number} tạm khóa", { n: locked })}</span>}
          </>
        }
        sub={locked ? t("Mở để xem tài khoản đang tạm khóa") : t("Thêm, sửa vai trò, đặt lại mật khẩu")}
        todo={locked > 0}
      />
      <AdminTile
        href="/admin/rooms"
        icon="qr"
        title={t("Phòng và mã QR")}
        value={unprinted ? <span className="text-d-dtd">{t("{n, plural, other {# phòng}} chưa in tờ QR", { n: unprinted })}</span> : t("Mọi phòng đã in tờ QR")}
        sub={t("Thêm, sửa phòng và khoa, in tờ QR dán phòng")}
        todo={unprinted > 0}
      />
      <AdminTile
        href="/admin/settings"
        icon="sliders"
        title={t("Cấu hình")}
        value={
          <span className="flex flex-col">
            {meals.map((m) => (
              <span key={m.meal}>
                {m.dayOffset === -1 ? t("{meal} chốt {time} hôm trước", { meal: mt.name(m.meal), time: m.time }) : t("{meal} chốt {time}", { meal: mt.name(m.meal), time: m.time })}
              </span>
            ))}
          </span>
        }
        sub={t("Giờ chốt, số món, chế độ ăn, kiêng khem")}
        todo={false}
      />
    </section>
  );
}
