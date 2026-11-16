// Các màn bên phải của trang điều dưỡng, theo canvas DD01–DD08.

import Link from "next/link";
import type { ReactNode } from "react";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { GENDER_LABEL, ageOn, wardRooms } from "@/server/admissions";
import { admissionTrack, mealOptions } from "@/server/options";
import { upcomingOrders, type UpcomingOrder } from "@/server/orders";
import { addDays, shortDay, toServiceDate, vnDayMonth, vnTime, vnToday } from "@/server/time";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { DietBadge, RestrictionPill, dietShortName, dietStyle } from "@/app/_components/diet";
import { Icon, type IconName } from "@/app/_components/icons";
import { EmptyState } from "@/app/_components/states";
import { qrSvg, roomUrl } from "@/server/qr";
import { PrintButton } from "./print-button";
import { PatientFields } from "./patient-fields";
import {
  admitAction,
  cancelUpcomingAction,
  confirmDischargeAction,
  dischargeCancelAction,
  editOrderAction,
  resetCodeAction,
  transferAction,
  unlockCodeAction,
  updateDietAction,
} from "./actions";
import { TIER_LABEL, deptShort } from "@/app/_components/dept";

type Room = Awaited<ReturnType<typeof wardRooms>>[number];
type Diet = { code: string; name: string };
type Tag = { code: string; label: string };

export type Ctx = {
  room: Room;
  base: string;
  roomBase: string;
  diets: Diet[];
  tags: Tag[];
  tagLabel: Map<string, string>;
  departments: { id: number; name: string; floor: number }[];
  deptId: number;
  staffId: number;
  sp: { phieu?: string; den?: string; lan?: string };
  usedLabels: string[];
};

const MEAL_LABEL: Record<Meal, string> = { SANG: "Sáng", TRUA: "Trưa", TOI: "Tối" };
const MEALS: Meal[] = ["SANG", "TRUA", "TOI"];

function Header({ title, meta, back, backLabel = "Hủy bỏ", right }: { title: ReactNode; meta?: ReactNode; back?: string; backLabel?: string; right?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="num text-[26px] leading-8 font-semibold">{title}</h1>
        {meta && <span className="meta num">{meta}</span>}
      </div>
      {right}
      {back && (
        <Link href={back} className="btn btn-ghost min-h-12 shrink-0 no-underline">
          {backLabel}
        </Link>
      )}
    </div>
  );
}

function Sec({ title, children, required }: { title: string; children: ReactNode; required?: boolean }) {
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-2.5 text-[17px] leading-6 font-bold">
        {title}
        {required && <span className="text-danger"> *</span>}
      </legend>
      {children}
    </fieldset>
  );
}

function DietChips({ diets, value }: { diets: Diet[]; value?: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {diets.map((d) => (
        <label key={d.code} className="chip">
          <input type="radio" name="dietCode" value={d.code} defaultChecked={d.code === value} required className="sr-only" />
          <span aria-hidden className={`size-3 rounded-[3px] ${dietStyle(d.code).bar}`} />
          {dietShortName(d.name)}
        </label>
      ))}
    </div>
  );
}

function TagChips({ tags, checked }: { tags: Tag[]; checked: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {tags.map((t) => (
        <label key={t.code} className="chip chip-danger">
          <input type="checkbox" name="restrictions" value={t.code} defaultChecked={checked.includes(t.code)} className="sr-only" />
          {t.label}
        </label>
      ))}
    </div>
  );
}

function Row({ cols = "56px minmax(0,1fr) auto", last, children }: { cols?: string; last?: boolean; children: ReactNode }) {
  return (
    <div className={`grid items-center gap-3 py-3.5 ${last ? "" : "border-b border-line"}`} style={{ gridTemplateColumns: cols }}>
      {children}
    </div>
  );
}

function LockNote({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted">
      <Icon name="lock" size={16} />
      {children}
    </span>
  );
}

function ActBtn({ href, icon, children, danger, disabled }: { href: string; icon: IconName; children: ReactNode; danger?: boolean; disabled?: boolean }) {
  const cls = `flex min-h-[60px] w-full items-center gap-3 rounded-[14px] border-[1.5px] px-4 text-[17px] font-semibold no-underline ${
    danger ? "border-danger text-danger" : "border-line text-ink"
  } bg-surface hover:bg-soft`;
  if (disabled) {
    return (
      <span aria-disabled className={`${cls} cursor-not-allowed opacity-50`}>
        <Icon name={icon} />
        {children}
      </span>
    );
  }
  return (
    <Link href={href} className={cls}>
      <Icon name={icon} />
      {children}
    </Link>
  );
}

function suits(o: UpcomingOrder, dietCode: string) {
  return !o.patientDishDiets.length || o.patientDishDiets.includes(dietCode);
}

function dm(d: Date) {
  return vnDayMonth(d);
}

/** Nhãn mock chưa dùng: "Bệnh nhân A", "Bệnh nhân B"… */
function nextLabel(used: Set<string>): string {
  for (let i = 1; i < 26 * 27; i++) {
    let s = "";
    let n = i;
    while (n > 0) {
      s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
      n = Math.floor((n - 1) / 26);
    }
    if (!used.has(`Bệnh nhân ${s}`)) return `Bệnh nhân ${s}`;
  }
  return "Bệnh nhân";
}

// ------------------------------------------------------------------ DD01 chi tiết phòng

export async function DetailScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const orders = await upcomingOrders(db, { admissionId: a.id });
  const today = vnToday();
  const todays = orders.filter((o) => o.serviceDate === today);
  const later = orders.filter((o) => o.serviceDate > today);
  const lockedToday = todays.find((o) => o.locked);
  const dietName = dietShortName(a.dietName);

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <h1 className="num flex flex-wrap items-center gap-2 text-[26px] leading-8 font-semibold">
            Phòng {ctx.room.roomCode}
            {ctx.room.tier !== "THUONG" && <span className="pill pill-lock text-[13px]">{TIER_LABEL[ctx.room.tier]}</span>}
          </h1>
          <span className="meta num">
            {patientLine(a)} · vào viện {dm(a.admittedAt)}
            {a.plannedDischargeAt && <> · ra viện dự kiến {vnTime(a.plannedDischargeAt)}</>}
          </span>
        </div>
        <DietBadge code={a.dietCode} name={a.dietName} large />
      </div>

      {a.restrictions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {a.restrictions.map((c) => (
            <RestrictionPill key={c} label={ctx.tagLabel.get(c) ?? c} />
          ))}
        </div>
      )}

      {a.plannedDischargeAt && (
        <ActionForm
          action={confirmDischargeAction}
          notice="page"
          confirm={{
            title: `Xác nhận ${a.label} đã rời phòng ${ctx.room.roomCode}?`,
            body: <span className="text-[17px]">Phòng sẽ trống để nhận người mới. Phiếu chưa hủy vẫn nấu và tính phí.</span>,
            confirmLabel: "Đã ra viện",
            danger: false,
          }}
          className="note flex flex-wrap items-center justify-between gap-3"
        >
          <input type="hidden" name="admissionId" value={a.id} />
          <span className="text-[15px]">
            Người bệnh báo ra viện lúc <b className="num">{vnTime(a.plannedDischargeAt)}</b>. Khi đã rời phòng, xác nhận để nhận người mới.
          </span>
          <SubmitButton variant="secondary" className="btn-sm">
            Xác nhận đã ra viện
          </SubmitButton>
        </ActionForm>
      )}

      <div className="flex flex-col">
        <span className="num pb-1 text-[17px] font-semibold">Phiếu {dm(toServiceDate(today))}</span>
        {MEALS.map((meal, i) => {
          const o = todays.find((x) => x.meal === meal);
          const last = i === MEALS.length - 1;
          if (!o) {
            return (
              <Row key={meal} last={last}>
                <span className="text-[15px] text-muted">{MEAL_LABEL[meal]}</span>
                <span className="text-[17px] text-muted">Chưa đặt</span>
                <span />
              </Row>
            );
          }
          const bad = !suits(o, a.dietCode);
          return (
            <Link key={meal} href={`${ctx.roomBase}&man=sua&phieu=${o.orderId}`} className="text-ink no-underline hover:bg-soft">
              <Row last={last}>
                <span className="text-[15px] text-muted">{MEAL_LABEL[meal]}</span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-[17px]" title={o.patientDish}>
                    {o.patientDish}
                    {o.guests > 0 && <span className="meta"> · khách × {o.guests}</span>}
                  </span>
                  {bad && (
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-d-dtd">
                      <Icon name="warn" size={18} />
                      Không hợp {dietName}
                    </span>
                  )}
                  {o.locked && <LockNote>Đã chốt</LockNote>}
                </span>
                {o.needsReview ? (
                  <span className="pill pill-warn">Xem lại</span>
                ) : (
                  <span className="text-primary" aria-label="Đã chọn">
                    <Icon name="check" strokeWidth={2.4} />
                  </span>
                )}
              </Row>
            </Link>
          );
        })}
        {later.length > 0 && (
          <p className="meta pt-2">
            Các ngày sau: {later.length} bữa đã đặt
            {later.some((o) => o.needsReview) && `, ${later.filter((o) => o.needsReview).length} cần xem lại`}
          </p>
        )}
      </div>

      <div className="mt-auto grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <ActBtn href={`${ctx.roomBase}&man=che-do`} icon="edit">
          Đổi chế độ ăn
        </ActBtn>
        <ActBtn href={lockedToday ? `${ctx.roomBase}&man=sua&phieu=${lockedToday.orderId}` : "#"} icon="lock" disabled={!lockedToday}>
          Sửa sau giờ chốt
        </ActBtn>
        <ActBtn href={`${ctx.roomBase}&man=chuyen`} icon="swap">
          Chuyển phòng
        </ActBtn>
        <ActBtn href={`${ctx.roomBase}&man=ma`} icon="key">
          Mã đặt món {a.locked && <span className="pill pill-off ml-auto">Đang khóa</span>}
        </ActBtn>
        <ActBtn href={`${ctx.roomBase}&man=huy`} icon="exit" danger>
          Hủy giúp khi ra viện
        </ActBtn>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ DD03 nhận bệnh nhân

export function AdmitScreen({ ctx }: { ctx: Ctx }) {
  const suggestion = nextLabel(new Set(ctx.usedLabels));
  return (
    <ActionForm action={admitAction} notice="page" className="flex flex-1 flex-col gap-4">
      <Header title={`Nhận bệnh nhân · Phòng ${ctx.room.roomCode}`} meta="Phòng đang trống" back={ctx.base} />
      <input type="hidden" name="roomId" value={ctx.room.roomId} />
      {/* Khoa và phòng lấy theo phòng đang chọn, không sửa ở đây. Mỗi phòng một người nên không có ô giường. */}
      <div className="grid max-w-[720px] gap-4 sm:grid-cols-2">
        <ReadOnly label="Khoa" value={ctx.room.department} />
        <ReadOnly label="Phòng · giường" value={`${ctx.room.roomCode} · G1${ctx.room.tier !== "THUONG" ? ` · ${TIER_LABEL[ctx.room.tier]}` : ""}`} />
      </div>
      <PatientFields suggestedLabel={suggestion} today={vnToday()} />
      <Sec title="Chế độ ăn" required>
        <DietChips diets={ctx.diets} value="BT" />
      </Sec>
      <Sec title="Kiêng khem, dị ứng">
        <TagChips tags={ctx.tags} checked={[]} />
      </Sec>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <span className="meta">Lưu xong sẽ hiện mã 4 số cho người nhà</span>
        <SubmitButton className="min-h-[60px] px-8">Lưu và lấy mã</SubmitButton>
      </div>
    </ActionForm>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1.5 text-[15px] font-semibold">
      <span>{label}</span>
      <span className="inp num flex items-center justify-between gap-2 bg-ground font-normal text-muted" aria-readonly="true">
        <span className="truncate">{value}</span>
        <Icon name="lock" size={18} className="shrink-0" />
      </span>
    </div>
  );
}

/** "Bệnh nhân A · 2400123456 · Nữ, 34 tuổi". Lượt cũ chưa có PID thì chỉ hiện nhãn. */
function patientLine(a: { label: string; pid: string | null; gender: "NAM" | "NU" | null; birthDate: Date | null }) {
  const bits = [a.label];
  if (a.pid) bits.push(a.pid);
  if (a.gender || a.birthDate) bits.push([a.gender && GENDER_LABEL[a.gender], a.birthDate && `${ageOn(a.birthDate)} tuổi`].filter(Boolean).join(", "));
  return bits.join(" · ");
}

// ------------------------------------------------------------------ DD04 đổi chế độ ăn

export async function DietScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const open = (await upcomingOrders(db, { admissionId: a.id })).filter((o) => !o.locked);
  return (
    <ActionForm action={updateDietAction} notice="page" className="flex flex-1 flex-col gap-4">
      <Header title={`Đổi chế độ ăn · Phòng ${ctx.room.roomCode}`} meta={`${a.label} · đang ${dietShortName(a.dietName)}`} back={ctx.roomBase} />
      <input type="hidden" name="admissionId" value={a.id} />
      <Sec title="Chế độ ăn mới" required>
        <DietChips diets={ctx.diets} value={a.dietCode} />
      </Sec>
      <Sec title="Kiêng khem, dị ứng">
        <TagChips tags={ctx.tags} checked={a.restrictions} />
      </Sec>
      {open.length > 0 && (
        <section className="rounded-2xl border-2 border-d-dtd bg-surface px-[18px] py-1">
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 pb-1">
            <span className="text-[17px] font-semibold text-d-dtd">Đổi chế độ thì {open.length} phiếu chưa chốt sẽ cần xem lại</span>
            <span className="meta">PVP sẽ hỏi lại món</span>
          </div>
          {open.slice(0, 6).map((o, i) => (
            <Row key={o.orderId} cols="100px minmax(0,1fr) auto" last={i === Math.min(open.length, 6) - 1}>
              <span className="text-[15px] text-muted">
                {MEAL_LABEL[o.meal]} {o.serviceDate.slice(8, 10)}/{o.serviceDate.slice(5, 7)}
              </span>
              <span className="truncate text-[17px]">{o.patientDish}</span>
              <span className="pill pill-warn">Xem lại</span>
            </Row>
          ))}
          {open.length > 6 && <p className="meta pb-3">và {open.length - 6} phiếu khác</p>}
        </section>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <LockNote>Bữa đã chốt giữ nguyên</LockNote>
        <SubmitButton className="min-h-[60px] px-8">Lưu chế độ ăn</SubmitButton>
      </div>
    </ActionForm>
  );
}

// ------------------------------------------------------------------ DD05 sửa phiếu (sau giờ chốt)

const REASONS = ["Đổi chỉ định", "BN không ăn được", "Nhầm món", "Khác"];

export async function EditOrderScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const orders = await upcomingOrders(db, { admissionId: a.id });
  const o = orders.find((x) => String(x.orderId) === ctx.sp.phieu) ?? orders.find((x) => x.locked) ?? orders[0];
  if (!o) {
    return (
      <>
        <Header title={`Sửa phiếu · Phòng ${ctx.room.roomCode}`} back={ctx.roomBase} backLabel="Quay lại" />
        <EmptyState icon="list" title="Chưa có phiếu nào từ hôm nay">
          PVP sẽ lên hỏi nếu phòng chưa đặt
        </EmptyState>
      </>
    );
  }
  const track = await admissionTrack(db, a.id);
  const menu = (await mealOptions(db, { date: o.serviceDate, track, meals: [o.meal] })).get(o.meal) ?? [];
  const day = o.serviceDate === vnToday() ? `${o.serviceDate.slice(8, 10)}/${o.serviceDate.slice(5, 7)}` : shortDay(o.serviceDate);
  return (
    <ActionForm action={editOrderAction} notice="page" className="flex flex-1 flex-col gap-4">
      <Header
        title={`${o.locked ? "Sửa sau giờ chốt" : "Đổi món"} · Phòng ${ctx.room.roomCode}`}
        meta={`Bữa ${MEAL_LABEL[o.meal].toLowerCase()} ${day}${o.cutoffAt ? ` · chốt ${vnTime(o.cutoffAt)}` : ""}`}
        back={ctx.roomBase}
      />
      <input type="hidden" name="orderId" value={o.orderId} />
      <input type="hidden" name="version" value={o.version} />
      {orders.length > 1 && (
        <div className="flex flex-wrap gap-2" aria-label="Chọn phiếu">
          {orders.slice(0, 9).map((x) => (
            <Link
              key={x.orderId}
              href={`${ctx.roomBase}&man=sua&phieu=${x.orderId}`}
              className={`chip min-h-10 px-3.5 text-sm no-underline ${x.orderId === o.orderId ? "on" : ""}`}
            >
              {x.locked && <Icon name="lock" size={14} />}
              {MEAL_LABEL[x.meal]} {x.serviceDate.slice(8, 10)}/{x.serviceDate.slice(5, 7)}
            </Link>
          ))}
        </div>
      )}
      <div className="note flex items-center gap-2.5">
        <Icon name={o.locked ? "lock" : "list"} size={20} />
        <span className="text-[15px]">
          Đang là <b>{o.patientDish}</b>
          {o.locked ? " · bếp đã nhận" : " · chưa chốt"}
          {o.guests > 0 && ` · khách × ${o.guests} giữ nguyên`}
        </span>
      </div>
      <Sec title="Đổi suất bệnh nhân sang" required>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {menu.map((m) => {
            const bad = m.diets.length > 0 && !m.diets.includes(a.dietCode);
            return (
              <label key={m.dishId} className={`opt ${m.kind === "MAM" ? "sm:col-span-3" : ""}`}>
                <input type="radio" name="dishId" value={m.dishId} defaultChecked={m.dishId === o.patientDishId} required className="sr-only" />
                <span className="radio" aria-hidden />
                <span className="flex min-w-0 flex-col">
                  <span className="line-clamp-2">
                    {m.name}
                    {m.standing && <span className="meta font-normal"> · gọi thay mâm</span>}
                  </span>
                  {m.kind === "MAM" && <span className="meta">{m.components.join(" · ")}</span>}
                  {bad && <span className="text-[13px] font-semibold text-d-dtd">Không hợp {dietShortName(a.dietName)}</span>}
                </span>
              </label>
            );
          })}
        </div>
        {menu.length === 0 && <p className="meta">Bữa này chưa có thực đơn.</p>}
      </Sec>
      <Sec title="Lý do" required={o.locked}>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r, i) => (
            <label key={r} className="chip">
              <input type="radio" name="reason" value={r} defaultChecked={o.locked && i === 0} required={o.locked} className="sr-only" />
              {r}
            </label>
          ))}
        </div>
        <input name="note" maxLength={140} placeholder="Ghi thêm (không bắt buộc)" className="inp inp-sm" />
      </Sec>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <span className="meta">{o.locked ? "Bếp thấy lý do trong mục Đã đổi sau khi in" : "Bữa chưa chốt, bếp nhận theo giờ chốt như thường"}</span>
        <SubmitButton className="min-h-[60px] px-8">Gửi bếp</SubmitButton>
      </div>
    </ActionForm>
  );
}

// ------------------------------------------------------------------ DD06 mã đặt món

export async function CodeScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const room = await db.room.findUniqueOrThrow({ where: { id: ctx.room.roomId }, select: { qrToken: true } });
  const url = await roomUrl(room.qrToken);
  const svg = await qrSvg(url);
  return (
    <>
      <Header
        title={`Mã đặt món · Phòng ${ctx.room.roomCode}`}
        meta={`${a.label} · cho người bệnh và người nhà`}
        back={ctx.roomBase}
        backLabel="Xong"
      />
      {a.lockedUntil && (
        <ActionForm action={unlockCodeAction} notice="page" className="alert-danger items-center">
          <input type="hidden" name="admissionId" value={a.id} />
          <Icon name="lock" size={28} />
          <div className="flex flex-1 flex-col">
            <b className="text-[17px]">Đang khóa do nhập sai 5 lần</b>
            <span className="num text-[15px]">Tự mở lúc {vnTime(a.lockedUntil)}</span>
          </div>
          <SubmitButton variant="danger" className="min-h-12">
            Mở khóa ngay
          </SubmitButton>
        </ActionForm>
      )}
      <div className="flex flex-col items-stretch gap-5 sm:flex-row">
        <div className="card flex flex-1 flex-col items-center gap-2.5 border-primary bg-primary-soft p-6 print:border-0">
          <span className="meta">Phòng {ctx.room.roomCode} · mã 4 số</span>
          <div className="flex gap-3" aria-label={`Mã ${a.verifyCode.split("").join(" ")}`}>
            {a.verifyCode.split("").map((c, i) => (
              <span key={i} className="num flex h-[84px] w-[72px] items-center justify-center rounded-[14px] border-2 border-line bg-surface text-[40px] font-bold">
                {c}
              </span>
            ))}
          </div>
          <span className="meta num">
            Cấp lúc {vnTime(a.codeIssuedAt)} · {dm(a.codeIssuedAt)}
          </span>
          <div className="mt-2 flex items-center gap-4 border-t border-line pt-4">
            <span
              role="img"
              aria-label={`Mã QR phòng ${ctx.room.roomCode}`}
              className="block size-[132px] flex-none overflow-hidden rounded-lg bg-surface [&>svg]:size-full"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <span className="flex flex-col gap-1 text-[15px]">
              <b>Quét mã QR dán ở phòng</b>
              <span className="text-muted">rồi nhập 4 số trên. Dùng Wi-Fi bệnh viện.</span>
              <a href={url} target="_blank" rel="noreferrer" className="meta break-all text-primary print:hidden">
                Mở trang người nhà
              </a>
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2.5 sm:w-[300px] print:hidden">
          <PrintButton />
          <Link href={`/dieu-duong/in-qr?khoa=${ctx.deptId}&phong=${ctx.room.roomId}`} className="btn btn-ghost w-full justify-start">
            <Icon name="grid" />
            In tờ QR dán phòng
          </Link>
          <ActionForm
            action={resetCodeAction}
            notice="page"
            confirm={{
              title: `Cấp mã mới cho phòng ${ctx.room.roomCode}?`,
              body: <span className="text-[17px]">Mã cũ hết hiệu lực ngay. Đưa mã mới cho người nhà.</span>,
              confirmLabel: "Cấp mã mới",
              danger: false,
            }}
          >
            <input type="hidden" name="admissionId" value={a.id} />
            <SubmitButton variant="secondary" pendingText="Đang cấp…" className="w-full justify-start">
              <Icon name="refresh" />
              Cấp mã mới
            </SubmitButton>
          </ActionForm>
          <details className="more">
            <summary>Khi nào cấp mã mới?</summary>
            <div className="body">Khi người khác biết mã. Mã cũ hết hiệu lực ngay.</div>
          </details>
        </div>
      </div>
      <p className="meta mt-auto">Mã hết hiệu lực khi người bệnh ra viện</p>
    </>
  );
}

// ------------------------------------------------------------------ DD07 chuyển phòng

export async function TransferScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const empty = await db.room.findMany({
    where: { admissions: { none: { dischargedAt: null } } },
    orderBy: { code: "asc" },
  });
  const byDept = new Map<number, typeof empty>();
  for (const r of empty) byDept.set(r.departmentId, [...(byDept.get(r.departmentId) ?? []), r]);
  const den = ctx.departments.find((d) => String(d.id) === ctx.sp.den) ?? ctx.departments.find((d) => d.id === ctx.deptId)!;
  const choices = byDept.get(den.id) ?? [];
  const moving = (await upcomingOrders(db, { admissionId: a.id })).length;
  return (
    <ActionForm action={transferAction} notice="page" className="flex flex-1 flex-col gap-4">
      <Header title={`Chuyển phòng · Phòng ${ctx.room.roomCode}`} meta={`${a.label} · ${dietShortName(a.dietName)}`} back={ctx.roomBase} />
      <input type="hidden" name="admissionId" value={a.id} />
      <Sec title="Khoa">
        <div className="flex max-w-[560px] gap-1 rounded-[14px] bg-soft p-1">
          {ctx.departments.map((d) => (
            <Link
              key={d.id}
              href={`${ctx.roomBase}&man=chuyen&den=${d.id}`}
              aria-current={d.id === den.id ? "true" : undefined}
              className={`flex min-h-12 flex-1 items-center justify-center rounded-[11px] text-[15px] font-semibold no-underline ${
                d.id === den.id ? "bg-surface text-ink shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"
              }`}
            >
              {deptShort(d.name)} · {byDept.get(d.id)?.length ?? 0} trống
            </Link>
          ))}
        </div>
      </Sec>
      <Sec title="Chọn phòng trống" required>
        {choices.length ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {choices.map((r) => (
              <label key={r.id} className="opt min-h-[76px] flex-col items-start gap-0.5">
                <input type="radio" name="toRoomId" value={r.id} required className="sr-only" />
                <span className="num text-xl font-semibold">{r.code}</span>
                <span className="meta">Trống</span>
              </label>
            ))}
          </div>
        ) : (
          <p className="meta">Khoa này không còn phòng trống.</p>
        )}
      </Sec>
      <section className="card flex items-center gap-3.5 px-[18px] py-3.5">
        <span className="num text-[26px] font-semibold">{ctx.room.roomCode}</span>
        <span className="text-primary">
          <Icon name="swap" size={28} />
        </span>
        <span className="text-[17px] text-muted">phòng mới</span>
        <span className="flex-1" />
        <span className="text-[17px]">
          <b className="num">{moving}</b> phiếu từ hôm nay đi theo người bệnh
        </span>
      </section>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <span className="meta">Mã đặt món giữ nguyên, người nhà quét QR ở phòng mới</span>
        <SubmitButton className="min-h-[60px] px-8" disabled={!choices.length}>
          Chuyển phòng
        </SubmitButton>
      </div>
    </ActionForm>
  );
}

// ------------------------------------------------------------------ DD02 hủy giúp khi ra viện

const TIMES = ["11:00", "13:00", "15:00", "17:00"];

function OrderStatus({ o }: { o: UpcomingOrder }) {
  return o.locked ? (
    <LockNote>Đã chốt · tính phí</LockNote>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted">
      <Icon name="clock" size={16} />
      <span className="num">Chốt {o.cutoffAt ? `${vnTime(o.cutoffAt)}${o.serviceDate !== vnToday() ? ` ${dm(o.cutoffAt)}` : ""}` : "?"}</span>
    </span>
  );
}

function CancelRows({ orders }: { orders: UpcomingOrder[] }) {
  const today = vnToday();
  const tomorrow = addDays(today, 1);
  return (
    <div className="flex flex-col">
      {orders.map((o, i) => (
        <label
          key={o.orderId}
          className={`group grid grid-cols-[26px_110px_minmax(0,1fr)_auto] items-center gap-3 py-3.5 ${i < orders.length - 1 ? "border-b border-line" : ""} ${
            o.locked ? "" : "cursor-pointer"
          }`}
        >
          <input
            type="checkbox"
            name="orderIds"
            value={o.orderId}
            defaultChecked={!o.locked}
            disabled={o.locked}
            className="size-[26px] accent-danger"
          />
          <span className="text-[15px] text-muted">
            {MEAL_LABEL[o.meal]} {o.serviceDate === today ? "hôm nay" : o.serviceDate === tomorrow ? "mai" : shortDay(o.serviceDate).slice(3)}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className={`truncate text-[17px] ${o.locked ? "text-muted" : "group-has-checked:text-muted group-has-checked:line-through"}`}>
              {o.patientDish}
              {o.guests > 0 && ` · khách × ${o.guests}`}
            </span>
            <OrderStatus o={o} />
          </span>
          {o.locked ? (
            <span className="pill pill-lock">Giữ</span>
          ) : (
            <>
              <span className="pill pill-off hidden group-has-checked:inline-flex">Hủy</span>
              <span className="pill pill-lock group-has-checked:hidden">Giữ</span>
            </>
          )}
        </label>
      ))}
    </div>
  );
}

export async function DischargeScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const orders = await upcomingOrders(db, { admissionId: a.id });
  const cancellable = orders.filter((o) => !o.locked).length;
  const planned = a.plannedDischargeAt ? vnTime(a.plannedDischargeAt) : null;
  return (
    <ActionForm
      action={dischargeCancelAction}
      notice="page"
      confirm={{
        title: `Hủy các bữa đã chọn của phòng ${ctx.room.roomCode}?`,
        body: (
          <div className="flex flex-col gap-1.5">
            <span className="text-[17px]">Bữa đã tick sẽ bị hủy, bữa đã chốt giữ nguyên và vẫn tính phí.</span>
          </div>
        ),
        confirmLabel: "Hủy giúp người bệnh",
      }}
      className="flex flex-1 flex-col gap-4"
    >
      <Header title={`Hủy giúp người bệnh · Phòng ${ctx.room.roomCode}`} meta={`${a.label} · ${dm(new Date())}`} back={ctx.roomBase} backLabel="Quay lại" />
      <input type="hidden" name="admissionId" value={a.id} />
      <Sec title="Giờ ra viện" required>
        <div className="flex flex-wrap items-center gap-2">
          {TIMES.map((t) => (
            <label key={t} className="chip num">
              <input type="radio" name="time" value={t} defaultChecked={planned ? planned === t : t === "15:00"} className="sr-only" />
              {t}
            </label>
          ))}
          <label className="chip">
            Giờ khác
            <input type="time" name="customTime" defaultValue={planned && !TIMES.includes(planned) ? planned : undefined} className="num w-[110px] bg-transparent" />
          </label>
        </div>
      </Sec>
      <div className="flex flex-col">
        <span className="pb-1 text-[17px] font-semibold">Phiếu bị ảnh hưởng</span>
        {orders.length ? <CancelRows orders={orders} /> : <p className="meta py-3">Không còn phiếu nào từ hôm nay.</p>}
      </div>
      <details className="more">
        <summary>Khi nào dùng?</summary>
        <div className="body">Khi người bệnh nhờ hủy giúp. Chưa nối OH nên hệ thống không tự biết ai ra viện. Phiếu không hủy vẫn tính phí.</div>
      </details>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <span className="num text-[17px]">
          Hủy được <b>{cancellable}</b> phiếu · Giữ <b>{orders.length - cancellable}</b> phiếu
        </span>
        <SubmitButton variant="danger" className="min-h-16 px-7">
          {cancellable ? "Hủy giúp người bệnh" : "Ghi giờ ra viện"}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}

// ------------------------------------------------------------------ DD08 hủy muộn sau khi đã ra viện

export async function LateCancelScreen({ ctx }: { ctx: Ctx }) {
  const gone = ctx.room.discharged.find((d) => String(d.id) === ctx.sp.lan) ?? ctx.room.discharged.find((d) => d.upcomingOrders > 0);
  if (!gone) {
    return (
      <>
        <Header title={`Hủy muộn · Phòng ${ctx.room.roomCode}`} back={ctx.base} backLabel="Quay lại" />
        <EmptyState title="Không còn phiếu nào phải hủy" />
      </>
    );
  }
  const orders = await upcomingOrders(db, { admissionId: gone.id });
  const cancellable = orders.filter((o) => !o.locked).length;
  return (
    <ActionForm
      action={cancelUpcomingAction}
      notice="page"
      confirm={{
        title: `Hủy các bữa đã chọn của phòng ${ctx.room.roomCode}?`,
        body: <span className="text-[17px]">{gone.label} đã ra viện. Bữa đã chốt giữ nguyên và vẫn tính phí.</span>,
        confirmLabel: "Hủy các bữa đã chọn",
      }}
      className="flex flex-1 flex-col gap-4"
    >
      <Header
        title={`Hủy muộn · Phòng ${ctx.room.roomCode}`}
        meta={`${gone.label} · đã ra viện ${vnTime(gone.dischargedAt)} ${dm(gone.dischargedAt)}`}
        back={ctx.room.admission ? ctx.roomBase : ctx.base}
        backLabel="Quay lại"
        right={
          !ctx.room.admission ? (
            <Link href={`${ctx.roomBase}&man=nhan`} className="btn btn-ghost min-h-12 no-underline">
              + Nhận BN
            </Link>
          ) : undefined
        }
      />
      <input type="hidden" name="admissionId" value={gone.id} />
      <input type="hidden" name="reason" value="Người bệnh nhắc hủy sau khi ra viện" />
      <div className="alert-danger items-center">
        <Icon name="warn" size={26} />
        <span className="text-[17px]">
          <b>Còn {orders.length} phiếu chưa hủy</b> · chưa ai hủy khi ra viện, vẫn tính phí nếu không hủy
        </span>
      </div>
      <CancelRows orders={orders} />
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <span className="meta">Ghi lại: điều dưỡng hủy giúp, lý do người bệnh nhắc</span>
        <SubmitButton variant="danger" className="min-h-[60px] px-8" disabled={!cancellable}>
          Hủy các bữa đã chọn
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
