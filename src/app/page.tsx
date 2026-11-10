import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { kitchenSummary } from "@/server/orders";
import { nextOpenMeal, wardDashboard } from "@/server/dashboard";
import { canAccess } from "@/server/auth";
import { requireStaff } from "@/server/session";
import { toServiceDate, vnDayMonth, vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/_components/staff-bar";
import { StaffFrame } from "@/app/_components/side-nav";
import { Icon, type IconName } from "@/app/_components/icons";
import { CardSkeleton } from "@/app/_components/states";

/** NV02: trang chủ sau đăng nhập. Số liệu hôm nay, lối vào từng màn, việc cần xử lý. */
export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <StaffFrame>
      <Suspense fallback={<StaffBarSkeleton />}>
        <StaffBar />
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

async function Dashboard({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  await connection();
  const staff = await requireStaff();
  const { khoa } = await searchParams;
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
      {nurse && <NurseHome khoa={typeof khoa === "string" ? khoa : undefined} />}
      {kitchen && <KitchenHome />}
      {pvp && <PvpHome khoa={typeof khoa === "string" ? khoa : undefined} />}
      {staff.role === "ADMIN" && <AdminHome />}
    </>
  );
}

async function NurseHome({ khoa }: { khoa?: string }) {
  const departments = await db.department.findMany({ orderBy: { floor: "asc" } });
  const dept = departments.find((d) => String(d.id) === khoa) ?? departments[0];
  if (!dept) return null;
  const d = await wardDashboard(db, { departmentId: dept.id });
  const base = `/dieu-duong?khoa=${dept.id}`;
  const firstEmpty = await db.room.findFirst({
    where: { departmentId: dept.id, admissions: { none: { dischargedAt: null } } },
    orderBy: { code: "asc" },
  });
  return (
    <section className="flex flex-col gap-5" aria-label="Điều dưỡng">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-xl font-semibold">
          {dept.name.replace(" (mock)", "")} · Tầng {dept.floor}
        </h2>
        {departments.length > 1 &&
          departments.map((x) => (
            <Link key={x.id} href={`/?khoa=${x.id}`} className={`chip min-h-10 no-underline ${x.id === dept.id ? "on" : ""}`}>
              {x.name.replace("Khoa ", "").replace(" (mock)", "")}
            </Link>
          ))}
      </div>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <Kpi label={d.next ? `Phòng chưa đặt ${d.next.label.toLowerCase()}` : "Phòng chưa đặt"} value={d.notOrdered} href={base} />
        <Kpi label="Phiếu cần xem lại" value={d.needsReview} tone={d.needsReview ? "warn" : undefined} href={base} />
        <Kpi label="Giường trống" value={d.empty} href={base} />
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
            <span className="meta">Không phiếu nào cần xem lại, không mã nào bị khóa</span>
          </div>
        ) : (
          <ul className="mt-2 flex flex-col">
            {d.todo.map((t, i) => (
              <li key={i} className="border-b border-line last:border-0">
                <Link
                  href={`${base}&phong=${t.roomId}${t.pill === "Hủy muộn" ? "&man=huy" : t.pill === "Khóa mã" ? "&man=ma" : ""}`}
                  className="grid min-h-14 grid-cols-[64px_1fr_auto] items-center gap-3 text-ink no-underline hover:bg-soft"
                >
                  <b className="num text-lg">{t.roomCode}</b>
                  <span className="text-[15px]">{t.text}</span>
                  <span className={`pill ${t.tone === "warn" ? "pill-warn" : t.tone === "off" ? "pill-off" : "pill-lock"}`}>{t.pill}</span>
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
      <h2 className="text-xl font-semibold">Bếp trung tâm</h2>
      {summary && next && (
        <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
          <Kpi label={`Phòng đã đặt ${next.label.toLowerCase()}`} value={`${summary.roomsOrdered}/${summary.openAdmissions}`} tone="pri" />
          <Kpi label="Suất bệnh nhân" value={summary.totalPatient} />
          <Kpi label="Suất khách" value={summary.totalGuest} />
          <Kpi label="Phiếu chờ chọn lại món" value={review} tone={review ? "warn" : undefined} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        <Tile href="/bep/dieu-phoi" icon="clock" title="Bảng điều phối" sub="Tổng suất, kiêng khem, in phiếu" />
        <Tile href="/bep/thuc-don" icon="list" title="Thực đơn tuần" sub="Sửa tay từng bữa" />
        <Tile href="/bep/thuc-don/dang" icon="upload" title="Đăng thực đơn" sub="Từ file Excel, kèm ảnh món" />
        <Tile href="/bep/mon" icon="file" title="Danh mục món" sub="Tên, giá suất khách, ảnh" />
        <Tile href="/bep/thu-khay" icon="check" title="Thu khay và phản hồi" sub="Món bị bỏ thừa, đánh giá của người nhà" />
      </div>
    </section>
  );
}

async function PvpHome({ khoa }: { khoa?: string }) {
  const departments = await db.department.findMany({ orderBy: { floor: "asc" } });
  const dept = departments.find((d) => String(d.id) === khoa) ?? departments[0];
  if (!dept) return null;
  const d = await wardDashboard(db, { departmentId: dept.id });
  const q = `?khoa=${dept.id}`;
  return (
    <section className="flex flex-col gap-5" aria-label="Phục vụ phòng">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-xl font-semibold">
          {dept.name.replace(" (mock)", "")} · Tầng {dept.floor}
        </h2>
        {departments.length > 1 &&
          departments.map((x) => (
            <Link key={x.id} href={`/?khoa=${x.id}`} className={`chip min-h-10 no-underline ${x.id === dept.id ? "on" : ""}`}>
              {x.name.replace("Khoa ", "").replace(" (mock)", "")}
            </Link>
          ))}
      </div>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3">
        <Kpi label={d.next ? `Phòng chưa đặt ${d.next.label.toLowerCase()}` : "Phòng chưa đặt"} value={d.notOrdered} tone={d.notOrdered ? "pri" : undefined} href={`/pvp/di-buong${q}`} />
        <Kpi label="Phiếu cần chọn lại" value={d.needsReview} tone={d.needsReview ? "warn" : undefined} href={`/pvp/di-buong${q}`} />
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

async function AdminHome() {
  const [staff, locked, unprinted] = await Promise.all([
    db.staffUser.count({ where: { active: true } }),
    db.staffUser.count({ where: { active: true, lockedUntil: { gt: new Date() } } }),
    db.room.count({ where: { qrPrintedAt: null } }),
  ]);
  return (
    <section className="flex flex-col gap-5" aria-label="Quản trị">
      <h2 className="text-xl font-semibold">Quản trị</h2>
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3">
        <Tile href="/quan-tri/tai-khoan" icon="user" title="Tài khoản" sub={`${staff} đang hoạt động${locked ? ` · ${locked} đang tạm khóa` : ""}`} />
        <Tile href="/quan-tri/phong" icon="grid" title="Khoa, phòng, mã QR" sub={unprinted ? `${unprinted} phòng chưa in tờ QR` : "Mọi phòng đã có tờ QR"} />
        <Tile href="/quan-tri/cau-hinh" icon="clock" title="Cấu hình" sub="Giờ chốt, số món, chế độ ăn, kiêng khem" />
      </div>
    </section>
  );
}
