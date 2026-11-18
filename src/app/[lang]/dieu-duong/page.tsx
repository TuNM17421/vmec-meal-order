import { Seg } from "@/app/[lang]/_components/seg";
import type { Metadata } from "next";
import Link from "next/link";
import { deptScopes } from "@/server/live";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { wardRooms } from "@/server/admissions";
import { nextOpenMeal } from "@/server/dashboard";
import { requireStaff } from "@/server/session";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { NoticeArea } from "@/app/[lang]/_components/action-form";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { AnimatedList } from "@/app/[lang]/_components/motion";
import { DietBadge, RestrictionPill, dietStyle } from "@/app/[lang]/_components/diet";
import { TIER_LABEL, deptLines } from "@/app/[lang]/_components/dept";
import { vnTime } from "@/server/time";
import {
  AdmitScreen,
  CodeScreen,
  DetailScreen,
  DietScreen,
  DischargeScreen,
  EditOrderScreen,
  LateCancelScreen,
  PlaceOrderScreen,
  TransferScreen,
  nextLabel,
  type Ctx,
} from "./screens";
import { DeptPicker } from "@/app/[lang]/pvp/dept-picker";
import { pickDept } from "@/app/[lang]/pvp/date";
import { Icon } from "@/app/[lang]/_components/icons";
import { getExtracted, getLocale } from "next-intl/server";
import { useExtracted, useLocale } from "next-intl";
import { tr } from "@/i18n/server-text";


export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Điều dưỡng · Suất ăn nội trú") };
}

type SP = PageProps<"/[lang]/dieu-duong">["searchParams"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * Màn điều dưỡng (DD10a, DD10b, DD01–DD08). Chưa chọn phòng: lưới phòng chiếm cả màn, có bộ lọc.
 * Chọn phòng: lưới thu thành cột trái, bên phải là chi tiết hoặc màn thao tác.
 * ?khoa= khoa (nhớ bằng cookie như Phục vụ phòng), ?loc= bộ lọc, ?phong= phòng đang chọn,
 * ?man= màn thao tác (nhan, che-do, sua, dat, ma, chuyen, huy).
 */
export default function NursePage({ searchParams }: PageProps<"/[lang]/dieu-duong">) {
  return (
    <NoticeArea>
      <Suspense
        fallback={
          <>
            <StaffBarSkeleton />
            <div className="flex flex-1 gap-4 px-5 py-4">
              <div className="w-[400px]">
                <CardSkeleton rows={4} />
              </div>
              <div className="flex-1">
                <CardSkeleton rows={2} />
              </div>
            </div>
          </>
        }
      >
        <Ward searchParams={searchParams} />
      </Suspense>
    </NoticeArea>
  );
}

type WardRoom = Awaited<ReturnType<typeof wardRooms>>[number];

const FILTERS = [{ key: "tat-ca" }, { key: "co-bn" }, { key: "trong" }, { key: "xu-ly" }] as const;
type Filter = (typeof FILTERS)[number]["key"];

const leftover = (r: WardRoom) => r.discharged.reduce((n, d) => n + d.upcomingOrders, 0);

/** Một nhãn trạng thái duy nhất cho mỗi phòng: việc cần làm quan trọng nhất (cùng thứ tự với "Cần xử lý" ở Trang chủ). */
/** short: chữ gọn cho dòng ở cột trái màn chia đôi, để nhãn không phải cắt chữ. */
type StatusKind = "gone" | "review" | "leftover" | "locked" | "discharge" | "unordered";

/** Nhãn trạng thái của phòng (mã, chưa thành chữ). */
function statusKind(r: WardRoom): StatusKind | null {
  const a = r.admission;
  const gone = r.discharged.find((d) => d.upcomingOrders > 0);
  if (!a && gone) return "gone";
  if (!a) return null;
  if (a.needsReview > 0) return "review";
  if (gone) return "leftover";
  if (a.locked) return "locked";
  if (a.plannedDischargeAt) return "discharge";
  // Ưu tiên thấp nhất: bếp không nấu suất mặc định cho người chưa đặt.
  if (a.unorderedNext) return "unordered";
  return null;
}

/** Chữ của nhãn trạng thái. Gọi t ngay trong hook để công cụ trích câu dịch nhận ra. */
function useRoomStatus(r: WardRoom): { text: string; short?: string; cls: string } | null {
  const t = useExtracted();
  const locale = useLocale();
  const a = r.admission;
  const n = leftover(r);
  switch (statusKind(r)) {
    case "gone":
      return { text: t("Đã ra viện · còn {n, plural, other {# phiếu}}", { n }), short: t("Ra viện · {n, plural, other {# phiếu}}", { n }), cls: "pill-off" };
    case "review":
      return { text: t("Chọn lại"), cls: "pill-warn" };
    case "leftover":
      return { text: t("Còn {n, plural, other {# phiếu}} cũ", { n }), cls: "pill-off" };
    case "locked":
      return { text: t("Khóa mã"), cls: "pill-off" };
    case "discharge":
      return { text: t("Ra viện {at}", { at: vnTime(a!.plannedDischargeAt!) }), cls: "pill-lock" };
    case "unordered": {
      const meal = tr(locale, a!.unorderedNext!);
      return { text: t("Chưa đặt bữa {meal}", { meal }), short: t("Chưa đặt {meal}", { meal }), cls: "pill-warn" };
    }
    default:
      return null;
  }
}

function matches(r: WardRoom, f: Filter) {
  if (f === "co-bn") return !!r.admission;
  if (f === "trong") return !r.admission;
  if (f === "xu-ly") return !!statusKind(r);
  return true;
}

async function Ward({ searchParams }: { searchParams: SP }) {
  await connection();
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  const locale = await getLocale();
  const filterLabel: Record<Filter, string> = { "tat-ca": t("Tất cả"), "co-bn": t("Có bệnh nhân"), trong: t("Trống"), "xu-ly": t("Cần xử lý") };
  const sp = await searchParams;
  const man = one(sp.man);
  const { dept, departments, hint } = await pickDept(one(sp.khoa));
  if (!dept) return <p className="p-6">{t("Chưa có khoa nào.")}</p>;

  const [rooms, diets, tags] = await Promise.all([
    nextOpenMeal(db).then((next) => wardRooms(db, { departmentId: dept.id, next })),
    // Chế độ ăn, mục kiêng đã ngừng dùng không còn trong lựa chọn.
    db.dietCode.findMany({ where: { active: true }, orderBy: { code: "asc" } }),
    db.restrictionTag.findMany({ where: { active: true }, orderBy: { label: "asc" } }),
  ]);
  const occupied = rooms.filter((r) => r.admission);

  // Phòng mặc định theo màn (đi từ Trang chủ không kèm phòng): nhận BN → phòng trống đầu tiên; hủy → phòng đang có việc hủy.
  const fallback = !man
    ? undefined
    : (man === "nhan" && rooms.find((r) => !r.admission)) ||
      (man === "huy" && rooms.find((r) => leftover(r) > 0 || r.admission?.plannedDischargeAt)) ||
      occupied[0] ||
      rooms[0];
  const selected = rooms.find((r) => String(r.roomId) === one(sp.phong)) ?? fallback;

  const loc: Filter = FILTERS.some((f) => f.key === one(sp.loc)) ? (one(sp.loc) as Filter) : "tat-ca";
  const base = `/dieu-duong?khoa=${dept.id}`;
  const listBase = `${base}${loc === "tat-ca" ? "" : `&loc=${loc}`}`;
  const shown = rooms.filter((r) => matches(r, loc));
  const dietCounts = diets
    .map((d) => ({ ...d, n: occupied.filter((r) => r.admission!.dietCode === d.code).length }))
    .filter((d) => d.n > 0);
  const tagLabel = new Map(tags.map((g) => [g.code, g.label]));
  const picker = <DeptPicker value={dept.id} departments={departments} hint={hint} />;
  const meta = t("{n, plural, other {# bệnh nhân}} · {empty, plural, other {# phòng trống}}", { n: occupied.length, empty: rooms.length - occupied.length });

  const filterBar = (compact: boolean) => (
    <Seg className={`flex gap-1 rounded-[14px] bg-soft p-1 ${compact ? "flex-wrap" : "w-full max-w-[640px]"}`} role="tablist" aria-label={t("Lọc phòng")}>
      {FILTERS.map((f) => {
        const n = rooms.filter((r) => matches(r, f.key)).length;
        const on = f.key === loc;
        return (
          <Link
            key={f.key}
            role="tab"
            aria-selected={on}
            href={`${base}${f.key === "tat-ca" ? "" : `&loc=${f.key}`}${compact && selected ? `&phong=${selected.roomId}${man ? `&man=${man}` : ""}` : ""}`}
            className={`flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[11px] px-3 text-[15px] font-semibold whitespace-nowrap no-underline ${
              on ? "bg-surface text-ink shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"
            }`}
          >
            {filterLabel[f.key]}
            <span className={`num text-sm ${f.key === "xu-ly" && n > 0 ? "text-d-dtd" : ""}`}>{n}</span>
          </Link>
        );
      })}
    </Seg>
  );

  // ---------------------------------------------------------------- DD10a: chưa chọn phòng, lưới cả màn
  if (!selected) {
    return (
      <>
        <StaffBar area="nurse" title={picker} meta={meta} live={deptScopes(dept.id)} />
        <main className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {filterBar(false)}
            <div className="flex flex-wrap gap-1.5">
              {dietCounts.map((d) => (
                <DietBadge key={d.code} code={d.code} name={`${d.name} ${d.n}`} />
              ))}
            </div>
          </div>
          {shown.length ? (
            // Đổi tab lọc thì dựng lưới mới và chỉ mờ dần vào; hiệu ứng bố cục chỉ dành cho thay đổi từng phòng.
            // content-start: hàng không bao giờ giãn theo chiều cao khung, card không bị kéo dài.
            <AnimatedList key={loc} as="div" className="list-in grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] content-start gap-3">
              {shown.map((r) => (
                <RoomCard key={r.roomId} r={r} base={listBase} />
              ))}
            </AnimatedList>
          ) : (
            <p className="meta py-8 text-center">{t("Không có phòng nào trong mục này.")}</p>
          )}
          <p className="meta">{t("Giai đoạn thử: chỉ nhãn \"Bệnh nhân A\"…, không nhập tên hay chẩn đoán thật.")}</p>
        </main>
      </>
    );
  }

  // ---------------------------------------------------------------- DD10b: đã chọn phòng, lưới thu thành cột trái
  const ctx: Ctx = {
    room: selected,
    base: listBase,
    roomBase: `${listBase}&phong=${selected.roomId}`,
    diets,
    tags,
    tagLabel,
    departments,
    deptId: dept.id,
    staffId: staff.id,
    sp: { phieu: one(sp.phieu), den: one(sp.den), lan: one(sp.lan), ngay: one(sp.ngay), bua: one(sp.bua) },
    usedLabels: rooms.flatMap((r) => [...(r.admission ? [r.admission.label] : []), ...r.discharged.map((d) => d.label)]),
  };
  const a = selected.admission;
  const hasLeftover = selected.discharged.some((d) => d.upcomingOrders > 0);
  const admitting = !a && !(hasLeftover && man !== "nhan");
  const suggestion = nextLabel(new Set(ctx.usedLabels));
  let screen: React.ReactNode;
  if (!a) {
    screen = admitting ? <AdmitScreen ctx={ctx} suggestion={suggestion} /> : <LateCancelScreen ctx={ctx} />;
  } else if (man === "huy" && hasLeftover && one(sp.lan)) {
    screen = <LateCancelScreen ctx={ctx} />;
  } else {
    screen =
      man === "che-do" ? <DietScreen ctx={ctx} />
      : man === "sua" ? <EditOrderScreen ctx={ctx} />
      : man === "dat" ? <PlaceOrderScreen ctx={ctx} />
      : man === "ma" ? <CodeScreen ctx={ctx} />
      : man === "chuyen" ? <TransferScreen ctx={ctx} />
      : man === "huy" ? <DischargeScreen ctx={ctx} />
      : <DetailScreen ctx={ctx} />;
  }

  // Máy tính bảng (dưới 1280px): ẩn thanh trái. Cột danh sách phòng chỉ hiện từ 1536px, đổi phòng bằng ‹ › và nút chọn trên thanh phòng.
  const at = shown.findIndex((r) => r.roomId === selected.roomId);
  const prev = at > 0 ? shown[at - 1] : undefined;
  const next = at >= 0 ? shown[at + 1] : shown[0];
  return (
    <>
      <style>{"@media (max-width: 1279.98px) { body:has([data-room-focus]) [data-side-nav] { display: none } }"}</style>
      <StaffBar
        area="nurse"
        title={admitting ? t("Nhận bệnh nhân") : t("Danh sách phòng")}
        meta={[dept.name, deptLines(dept, undefined, locale).aside].filter(Boolean).join(" · ")}
        live={deptScopes(dept.id)}
        back={{ href: listBase, label: t("Về lưới phòng") }}
      />
      <div data-room-focus className="flex flex-none flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3 sm:flex-nowrap sm:gap-3.5">
        <StepLink r={prev} base={listBase} label={t("Phòng trước")} icon="left" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="num flex flex-wrap items-center gap-2 text-[28px] leading-8 font-bold">
            {selected.roomCode}
            {selected.tier !== "THUONG" && <span className="pill pill-lock text-[13px]">{tr(locale, TIER_LABEL[selected.tier])}</span>}
          </span>
          <RoomSub r={selected} tagLabel={tagLabel} suggestion={suggestion} />
        </div>
        <details className="relative order-last w-full sm:order-none sm:w-auto">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-xl border-[1.5px] border-line bg-surface px-3.5 text-base font-semibold whitespace-nowrap hover:bg-soft [&::-webkit-details-marker]:hidden">
            {filterLabel[loc]} <span className="num">{shown.length}</span>
            <Icon name="down" size={20} />
          </summary>
          <div className="card absolute top-[calc(100%+8px)] right-0 z-30 flex max-h-[70dvh] w-[min(560px,calc(100vw-32px))] flex-col gap-2 overflow-y-auto p-3 shadow-[0_12px_32px_rgba(28,42,56,.18)]">
            {filterBar(true)}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-1.5">
              {shown.map((r) => (
                <RoomRow key={r.roomId} r={r} on={r.roomId === selected.roomId} base={listBase} />
              ))}
            </div>
          </div>
        </details>
        <StepLink r={next} base={listBase} label={t("Phòng sau")} icon="right" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 px-4 py-4 sm:px-6 2xl:flex-row">
        <nav aria-label={t("Danh sách phòng")} className="hidden flex-none flex-col gap-1.5 2xl:flex 2xl:max-h-[calc(100dvh-180px)] 2xl:w-[300px] 2xl:overflow-y-auto 2xl:pr-1">
          <Link href={listBase} className="btn btn-ghost min-h-12 justify-start no-underline">
            <Icon name="grid" />
            {t("Xem tổng quan")}
          </Link>
          {filterBar(true)}
          <AnimatedList key={loc} as="div" className="list-in flex flex-col gap-1.5 pt-1">
            {shown.map((r) => (
              <RoomRow key={r.roomId} r={r} on={r.roomId === selected.roomId} base={listBase} />
            ))}
          </AnimatedList>
        </nav>
        <main className="card relative flex min-w-0 flex-1 flex-col gap-4 p-5 md:max-h-[calc(100dvh-180px)] md:overflow-y-auto">{screen}</main>
      </div>
    </>
  );
}

/** Nút ‹ › đổi sang phòng trước, sau trong bộ lọc đang chọn. */
function StepLink({ r, base, label, icon }: { r?: WardRoom; base: string; label: string; icon: "left" | "right" }) {
  const cls = "flex size-12 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-line bg-surface text-ink";
  if (!r)
    return (
      <span aria-disabled className={`${cls} opacity-40`} aria-label={label}>
        <Icon name={icon} size={22} />
      </span>
    );
  return (
    <Link href={roomHref(r, base)} aria-label={`${label}: ${r.roomCode}`} title={r.roomCode} className={`${cls} hover:bg-soft`}>
      <Icon name={icon} size={22} />
    </Link>
  );
}

/** Dòng phụ dưới mã phòng: người đang nằm, chế độ ăn, kiêng khem; phòng trống thì nhãn sẽ đặt. */
function RoomSub({ r, tagLabel, suggestion }: { r: WardRoom; tagLabel: Map<string, string>; suggestion: string }) {
  const t = useExtracted();
  const a = r.admission;
  const gone = r.discharged.find((d) => d.upcomingOrders > 0);
  const st = useRoomStatus(r);
  if (!a && !gone) return <span className="text-base text-muted">{t("Phòng trống · sẽ đặt nhãn {label}", { label: suggestion })}</span>;
  const who = a ?? gone!;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-base text-muted">{a ? who.label : t("{label} đã ra viện", { label: who.label })}</span>
      <DietBadge code={who.dietCode} name={who.dietName} />
      {a?.restrictions.map((c) => (
        <RestrictionPill key={c} label={t("KIÊNG: {x}", { x: tagLabel.get(c) ?? c })} />
      ))}
      {st && <span className={`pill num ${st.cls}`}>{st.text}</span>}
    </span>
  );
}

function roomHref(r: WardRoom, base: string) {
  const gone = r.discharged.find((d) => d.upcomingOrders > 0);
  return r.admission ? `${base}&phong=${r.roomId}` : gone ? `${base}&phong=${r.roomId}&man=huy` : `${base}&phong=${r.roomId}&man=nhan`;
}

/** Ô phòng ở lưới cả màn (DD10a). */
function RoomCard({ r, base }: { r: WardRoom; base: string }) {
  const t = useExtracted();
  const a = r.admission;
  const gone = r.discharged.find((d) => d.upcomingOrders > 0);
  const who = a ?? gone;
  const st = useRoomStatus(r);
  const stripe = who ? dietStyle(who.dietCode).bar : "";
  return (
    <Link
      href={roomHref(r, base)}
      className={`relative flex min-h-[132px] flex-col gap-1.5 overflow-hidden rounded-[14px] border-[1.5px] py-3 pr-3.5 pl-[18px] text-ink no-underline hover:border-primary ${
        who ? "border-line bg-surface" : "border-dashed border-line bg-soft text-muted"
      }`}
    >
      {stripe && <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${stripe}`} />}
      {/* Không đủ chỗ thì nhãn xuống dòng dưới mã phòng, không bao giờ bị cắt. */}
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="num text-xl font-semibold text-ink">{r.roomCode}</span>
        {st && <span className={`pill num shrink-0 ${st.cls}`}>{st.text}</span>}
      </span>
      {who ? (
        <>
          <span className="meta truncate">{who.label}</span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <DietBadge code={who.dietCode} name={who.dietName} />
            {a && a.restrictions.length > 0 && <span className="text-sm font-semibold text-danger">{t("{n, plural, other {# kiêng khem}}", { n: a.restrictions.length })}</span>}
          </span>
        </>
      ) : (
        <>
          <span className="text-[15px]">{t("Phòng trống")}</span>
          <span className="mt-auto font-bold text-primary">{t("+ Nhận bệnh nhân")}</span>
        </>
      )}
    </Link>
  );
}

/** Dòng phòng ở cột trái khi đã chọn phòng (DD10b): tối đa một nhãn trạng thái. */
function RoomRow({ r, on, base }: { r: WardRoom; on: boolean; base: string }) {
  const t = useExtracted();
  const a = r.admission;
  const gone = r.discharged.find((d) => d.upcomingOrders > 0);
  const who = a ?? gone;
  const st = useRoomStatus(r);
  const stripe = who ? dietStyle(who.dietCode).bar : "";
  return (
    <Link
      href={roomHref(r, base)}
      aria-current={on ? "true" : undefined}
      className={`relative flex min-h-[60px] flex-col justify-center gap-0.5 overflow-hidden rounded-xl border-[1.5px] py-2 pr-3 pl-[18px] text-[15px] text-ink no-underline ${
        who ? "bg-surface" : "border-dashed bg-soft text-muted"
      } ${on ? "border-primary shadow-[inset_0_0_0_1.5px_var(--color-primary)]" : "border-line"}`}
    >
      {stripe && <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${stripe}`} />}
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="num text-lg font-semibold text-ink">{r.roomCode}</span>
        {st ? <span className={`pill num shrink-0 ${st.cls}`} title={st.text}>{st.short ?? st.text}</span> : !who && <span className="text-sm font-bold text-ink">{t("+ Nhận BN")}</span>}
      </span>
      {who ? (
        <span className="meta flex min-w-0 items-center gap-1.5">
          <span className="truncate">{who.label}</span>
          {/* Màn hẹp: chế độ ăn đã có ở vạch màu bên trái, bỏ chữ để nhãn không bị cắt. */}
          <span aria-hidden className="hidden lg:inline">·</span>
          <span className="hidden truncate lg:inline">{who.dietName}</span>
          {a && a.restrictions.length > 0 && <span className="shrink-0 font-semibold text-danger">· {t("{n, plural, other {# kiêng}}", { n: a.restrictions.length })}</span>}
        </span>
      ) : (
        <span className="meta">{t("Phòng trống")}</span>
      )}
    </Link>
  );
}
