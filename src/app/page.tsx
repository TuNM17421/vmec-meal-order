import type { Metadata } from "next";
import Link from "next/link";
import { deptScopes } from "@/server/live";
import { pickDept } from "@/app/pvp/date";
import { DeptPicker } from "@/app/pvp/dept-picker";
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
import { ROLE_LABEL, StaffBar, StaffBarSkeleton } from "@/app/_components/staff-bar";
import { StaffFrame } from "@/app/_components/side-nav";
import { Icon, type IconName } from "@/app/_components/icons";
import { CardSkeleton } from "@/app/_components/states";

export const metadata: Metadata = { title: "Trang chủ · Suất ăn nội trú" };

type SP = PageProps<"/">["searchParams"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** NV02: trang chủ sau đăng nhập. Số liệu hôm nay, lối vào từng màn, việc cần xử lý. */
export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <StaffFrame>
      <Suspense fallback={<StaffBarSkeleton />}>
        <HomeBar searchParams={searchParams} />
      </Suspense>
      <main className="mx-auto flex w-full max-w-[1180px] flex-1 flex-col gap-6 px-6 py-6">
        <Suspense fallback={<CardSkeleton rows={3} />}>
          <Dashboard searchParams={searchParams} />
        </Suspense>
      </main>
    </StaffFrame>
  );
}

function Kpi({ label, value, tone, href }: { label: string; value: number | string; tone?: "warn" | "pri"; href?: string }) {
  const body = (
    <>
      <span className="meta">{label}</span>
      <b className={`num text-[32px] leading-[38px] ${tone === "warn" ? "text-d-dtd" : tone === "pri" ? "text-primary" : "text-ink"}`}>{value}</b>
    </>
  );
  const cls = `flex flex-col gap-1 rounded-[14px] bg-surface px-4 py-3.5 text-ink no-underline ${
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
  const staff = await requireStaff();
  if (staff.role === "KITCHEN") return <StaffBar live={["tat-ca"]} />;
  // Quản trị: ô chọn khoa chỉ ở các màn nhóm Khoa; Trang chủ dùng khoa đã chọn lần trước cho thẻ Khoa.
  if (staff.role === "ADMIN") return <StaffBar title="Trang chủ" live={["tat-ca"]} />;
  const { dept, departments, hint } = await pickDept(one((await searchParams).khoa));
  return <StaffBar title={dept ? <DeptPicker value={dept.id} departments={departments} hint={hint} /> : "Trang chủ"} live={dept ? deptScopes(dept.id) : ["tat-ca"]} />;
}

/** Màn bị chặn vì vai trò không có quyền (session.ts chuyển về đây kèm ?khong-mo=). */
function Blocked({ role, path }: { role: keyof typeof ROLE_LABEL; path: string }) {
  const key = activeNav(NAV_GROUPS, path);
  const item = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.key === key);
  return (
    <div role="alert" className="flex items-start gap-3 rounded-[14px] border border-d-dtd bg-warn-soft px-4 py-3 text-[15px] text-ink">
      <span className="text-d-dtd">
        <Icon name="lock" size={22} />
      </span>
      <span>
        Tài khoản {ROLE_LABEL[role]} không mở được màn <b>{item?.label ?? path}</b>. Cần dùng màn này thì nhờ quản trị đổi vai trò.
      </span>
    </div>
  );
}

async function Dashboard({ searchParams }: { searchParams: SP }) {
  await connection();
  const staff = await requireStaff();
  const sp = await searchParams;
  const khoa = one(sp.khoa);
  const blocked = one(sp["khong-mo"]);
  const today = vnToday();
  const next = await nextOpenMeal(db);
  const nurse = canAccess(staff.role, "nurse");
  const kitchen = canAccess(staff.role, "kitchen");
  const pvp = staff.role === "PVP";

  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="num text-[26px] font-semibold">Hôm nay · {vnDayMonth(toServiceDate(today))}</h1>
        {next && (
          <span className="inline-flex items-center gap-2 text-[15px] text-muted">
            <Icon name="clock" size={20} />
            Chốt {next.label.toLowerCase()} lúc <b className="num text-ink">{next.time}</b>
          </span>
        )}
      </div>
      {blocked?.startsWith("/") && <Blocked role={staff.role} path={blocked} />}
      {staff.role === "ADMIN" ? (
        <>
          <AdminHome />
          {/* Quản trị ít khi cần số của khoa và bếp: thu thành hai thẻ, mở ra khi cần. */}
          <Fold title="Khoa" sub="Phòng chưa đặt, phiếu cần chọn lại món, phòng trống">
            <NurseHome khoa={khoa} />
          </Fold>
          <Fold title="Bếp" sub="Suất bữa sắp chốt, thực đơn, danh mục món">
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
  const d = await wardDashboard(db, { departmentId: dept.id });
  const base = `/dieu-duong?khoa=${dept.id}`;
  const firstEmpty = await db.room.findFirst({
    where: { departmentId: dept.id, admissions: { none: { dischargedAt: null } } },
    orderBy: { code: "asc" },
  });
  return (
    <section className="flex flex-col gap-5" aria-label="Điều dưỡng">
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <Kpi label={d.next ? `Phòng chưa đặt ${d.next.label.toLowerCase()}` : "Phòng chưa đặt"} value={d.notOrdered} href={base} />
        <Kpi label="Phiếu cần chọn lại món" value={d.needsReview} tone={d.needsReview ? "warn" : undefined} href={`${base}&loc=xu-ly`} />
        <Kpi label="Phòng trống" value={d.empty} href={`${base}&loc=trong`} />
        <Kpi label="Ra viện hôm nay" value={d.leavingToday} href={base} />
      </div>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <Tile href={base} icon="bed" title="Danh sách phòng" sub={`${d.total - d.empty} BN · ${d.empty} trống`} />
        <Tile
          href={firstEmpty ? `${base}&phong=${firstEmpty.id}&man=nhan` : base}
          icon="plus"
          title="Nhận bệnh nhân"
          sub={firstEmpty ? `Phòng trống gần nhất ${firstEmpty.code}` : "Khoa đã đủ người"}
        />
        <Tile href={`${base}&man=ma`} icon="key" title="Mã đặt món" sub="Xem, in, cấp lại mã 4 số" />
        <Tile href={`${base}&man=huy`} icon="exit" title="Hủy giúp khi ra viện" sub="Khi người bệnh nhờ hủy bữa" />
      </div>
      <div className="card p-5">
        <h3 className="text-lg font-semibold">Cần xử lý</h3>
        {d.todo.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <span className="text-muted">
              <Icon name="check" size={40} />
            </span>
            <b className="text-lg">Không có việc tồn</b>
            <span className="meta">Không phiếu nào cần chọn lại món, không mã nào bị khóa</span>
          </div>
        ) : (
          <ul className="mt-2 flex flex-col">
            {byRoom(d.todo).map((g) => (
              <li key={g[0].roomId} className="border-b border-line last:border-0">
                <Link
                  href={`${base}&phong=${g[0].roomId}${g[0].pill === "Hủy muộn" ? "&man=huy" : g[0].pill === "Khóa mã" ? "&man=ma" : ""}`}
                  className="grid min-h-14 grid-cols-[minmax(64px,auto)_minmax(0,1fr)_auto] items-center gap-3 py-2 text-ink no-underline hover:bg-soft"
                >
                  <b className="num text-lg">{g[0].roomCode}</b>
                  <span className="flex flex-col gap-0.5 text-[15px]">
                    {g.map((t, i) => (
                      <span key={i}>{t.text}</span>
                    ))}
                  </span>
                  <span className="flex flex-wrap justify-end gap-1.5">
                    {[...new Map(g.map((t) => [t.pill, t])).values()].map((t) => (
                      <span key={t.pill} className={`pill ${t.tone === "warn" ? "pill-warn" : t.tone === "off" ? "pill-off" : "pill-lock"}`}>
                        {t.pill}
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
  const next = await nextOpenMeal(db);
  const [summary, review] = await Promise.all([
    next ? kitchenSummary(db, { serviceDate: next.serviceDate, meal: next.meal }) : null,
    db.mealOrder.count({ where: { status: "OPEN", needsReview: true, serviceDate: { gte: toServiceDate(vnToday()) } } }),
  ]);
  return (
    <section className="flex flex-col gap-5" aria-label="Bếp">
      {summary && next && (
        <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
          <Kpi label={`Phòng đã đặt ${next.label.toLowerCase()}`} value={`${summary.roomsOrdered}/${summary.openAdmissions}`} tone="pri" />
          <Kpi label="Suất bệnh nhân" value={summary.totalPatient} />
          <Kpi label="Suất khách" value={summary.totalGuest} />
          <Kpi label="Phiếu cần chọn lại món" value={review} tone={review ? "warn" : undefined} href={review ? "/bep/cho-chon-lai" : undefined} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <Tile href="/bep/dieu-phoi" icon="clock" title="Bảng điều phối" sub="Tổng suất, kiêng khem, in phiếu · số trên thanh trái là phiếu đổi sau giờ chốt" />
        <Tile href="/bep/thuc-don" icon="list" title="Thực đơn tuần" sub="Sửa tay từng bữa" />
        <Tile href="/bep/thuc-don/dang" icon="upload" title="Đăng thực đơn" sub="Từ file Excel, kèm ảnh món" />
        <Tile href="/bep/mon" icon="file" title="Danh mục món" sub="Tên, ảnh, chế độ ăn, thành phần" />
        <Tile href="/bep/thu-khay" icon="check" title="Thu khay và phản hồi" sub="Món bị bỏ thừa, đánh giá của người nhà" />
      </div>
    </section>
  );
}

async function PvpHome({ khoa }: { khoa?: string }) {
  const { dept } = await pickDept(khoa);
  if (!dept) return null;
  const d = await wardDashboard(db, { departmentId: dept.id });
  const q = `?khoa=${dept.id}`;
  return (
    <section className="flex flex-col gap-5" aria-label="Phục vụ phòng">
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3">
        <Kpi label={d.next ? `Phòng chưa đặt ${d.next.label.toLowerCase()}` : "Phòng chưa đặt"} value={d.notOrdered} tone={d.notOrdered ? "pri" : undefined} href={`/pvp/di-buong${q}`} />
        <Kpi label="Phiếu cần chọn lại món" value={d.needsReview} tone={d.needsReview ? "warn" : undefined} href={`/pvp/di-buong${q}`} />
        <Kpi label="Phòng trống" value={d.empty} href={`/pvp${q}`} />
      </div>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3">
        <Tile href={`/pvp/di-buong${q}`} icon="bed" title="Đi buồng" sub="Hỏi phòng chưa đặt, phiếu cần chọn lại" />
        <Tile href={`/pvp${q}`} icon="grid" title="Tổng quan khoa" sub="Món từng phòng theo bữa" />
        <Tile href={`/pvp/thu-khay${q}`} icon="check" title="Thu khay" sub="Ghi mức ăn từng khay sau bữa" />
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
      <span className="num text-[17px] leading-7 font-semibold">{value}</span>
      <span className="meta mt-auto">{sub}</span>
    </Link>
  );
}

/** Quản trị: một hàng ba ô bấm được (số kèm lối tắt); số của khoa và bếp nằm trong hai thẻ thu gọn bên dưới. */
async function AdminHome() {
  const [staff, locked, unprinted, meals] = await Promise.all([
    db.staffUser.count({ where: { active: true } }),
    db.staffUser.count({ where: { active: true, lockedUntil: { gt: new Date() } } }),
    db.room.count({ where: { qrPrintedAt: null, active: true } }),
    getMealConfig(db),
  ]);
  return (
    <section className="grid gap-3.5 md:grid-cols-3" aria-label="Quản trị">
      <AdminTile
        href={locked ? "/quan-tri/tai-khoan?loc=tam-khoa" : "/quan-tri/tai-khoan"}
        icon="user"
        title="Tài khoản"
        value={
          <>
            {staff} đang hoạt động
            {locked > 0 && <span className="text-d-dtd"> · {locked} tạm khóa</span>}
          </>
        }
        sub={locked ? "Mở để xem tài khoản đang tạm khóa" : "Thêm, sửa vai trò, đặt lại mật khẩu"}
        todo={locked > 0}
      />
      <AdminTile
        href="/quan-tri/phong"
        icon="qr"
        title="Phòng và mã QR"
        value={unprinted ? <span className="text-d-dtd">{unprinted} phòng chưa in tờ QR</span> : "Mọi phòng đã in tờ QR"}
        sub="Thêm, sửa phòng và khoa, in tờ QR dán phòng"
        todo={unprinted > 0}
      />
      <AdminTile
        href="/quan-tri/cau-hinh"
        icon="sliders"
        title="Cấu hình"
        value={
          <span className="flex flex-col">
            {meals.map((m) => (
              <span key={m.meal}>
                {m.label} chốt {m.time}
                {m.dayOffset === -1 ? " hôm trước" : ""}
              </span>
            ))}
          </span>
        }
        sub="Giờ chốt, số món, chế độ ăn, kiêng khem"
        todo={false}
      />
    </section>
  );
}
