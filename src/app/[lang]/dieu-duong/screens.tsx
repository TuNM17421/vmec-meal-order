// Các màn bên phải của trang điều dưỡng, theo canvas DD01–DD08.

import Link from "next/link";
import type { ReactNode } from "react";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { GENDER_LABEL, ageOn, pidVerifyCode, wardRooms } from "@/server/admissions";
import { admissionTrack, mealOptions } from "@/server/options";
import { upcomingOrders, type UpcomingOrder } from "@/server/orders";
import { patientDay } from "@/server/patient";
import { traitConflicts } from "@/server/traits";
import { addDays, shortDay, toServiceDate, vnDayMonth, vnTime, vnToday } from "@/server/time";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { DietBadge, RestrictionPill, dietStyle } from "@/app/[lang]/_components/diet";
import { Icon, type IconName } from "@/app/[lang]/_components/icons";
import { EmptyState } from "@/app/[lang]/_components/states";
import { qrSvg, roomUrl } from "@/server/qr";
import { PrintButton } from "./print-button";
import { AdmitForm, StickyBar } from "./patient-fields";
import { DischargeTime, OrderForm, SubmitWhenChanged, TransferForm, type DishChoice } from "./forms";
import {
  cancelUpcomingAction,
  confirmDischargeAction,
  dischargeCancelAction,
  editOrderAction,
  placeOrderAction,
  resetCodeAction,
  transferAction,
  unlockCodeAction,
  updateDietAction,
} from "./actions";
import { TIER_LABEL, deptLines } from "@/app/[lang]/_components/dept";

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
  sp: { phieu?: string; den?: string; lan?: string; ngay?: string; bua?: string };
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
          {d.name}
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
  const cls = `flex min-h-[60px] w-full items-center gap-3 rounded-[14px] whitespace-nowrap border-[1.5px] px-4 text-[17px] font-semibold no-underline ${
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
  const today = vnToday();
  const tomorrow = addDays(today, 1);
  const [orders, ...days] = await Promise.all([
    upcomingOrders(db, { admissionId: a.id }),
    patientDay(db, { admissionId: a.id, dietCode: a.dietCode, date: today }),
    patientDay(db, { admissionId: a.id, dietCode: a.dietCode, date: tomorrow }),
  ]);
  const review = orders.filter((o) => o.needsReview && !o.locked);
  const later = orders.filter((o) => o.serviceDate > tomorrow);
  const firstOrder = orders.find((o) => o.locked) ?? orders[0];
  const dietName = a.dietName;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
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

      {review.length > 0 && (
        <div className="note flex flex-col gap-1 border border-d-dtd/40 bg-d-dtd-soft">
          <b className="flex items-center gap-2 text-[17px] text-d-dtd">
            <Icon name="warn" size={20} />
            {review.length} phiếu cần chọn lại món
          </b>
          <span className="text-[15px]">
            Bếp đổi thực đơn hoặc chế độ ăn vừa đổi nên món đã chọn không còn hợp. Phục vụ phòng sẽ hỏi lại khi đi buồng; điều dưỡng cũng có thể bấm vào bữa
            để chọn giúp:{" "}
            {review.slice(0, 4).map((o, i) => (
              <span key={o.orderId}>
                {i > 0 && ", "}
                <Link href={`${ctx.roomBase}&man=sua&phieu=${o.orderId}`} className="font-semibold">
                  {MEAL_LABEL[o.meal].toLowerCase()} {o.serviceDate === today ? "hôm nay" : o.serviceDate === tomorrow ? "mai" : `${o.serviceDate.slice(8, 10)}/${o.serviceDate.slice(5, 7)}`}
                </Link>
              </span>
            ))}
            {review.length > 4 && ` và ${review.length - 4} phiếu khác`}
          </span>
        </div>
      )}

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

      {[today, tomorrow].map((date, di) => (
        <div key={date} className="flex flex-col">
          <span className="num pb-1 text-[17px] font-semibold">
            Phiếu {di === 0 ? "hôm nay" : "ngày mai"} · {dm(toServiceDate(date))}
          </span>
          {MEALS.map((meal, i) => {
            const o = orders.find((x) => x.serviceDate === date && x.meal === meal);
            const slot = days[di].find((x) => x.meal === meal);
            const last = i === MEALS.length - 1;
            if (!o) {
              const canPlace = slot && !slot.locked && slot.dishes.length > 0;
              return (
                <Row key={meal} last={last}>
                  <span className="text-[15px] text-muted">{MEAL_LABEL[meal]}</span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-[17px] text-muted">Chưa đặt</span>
                    {slot?.locked ? (
                      <LockNote>Đã chốt</LockNote>
                    ) : slot && !slot.dishes.length ? (
                      <span className="meta">Bếp chưa đăng thực đơn</span>
                    ) : (
                      slot && <span className="meta num">Chốt {vnTime(slot.cutoffAt)}</span>
                    )}
                  </span>
                  {canPlace ? (
                    <Link href={`${ctx.roomBase}&man=dat&ngay=${date}&bua=${meal}`} className="btn btn-ghost btn-sm min-h-11 no-underline">
                      Đặt giúp
                    </Link>
                  ) : (
                    <span />
                  )}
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
                    <span className="pill pill-warn">Chọn lại</span>
                  ) : (
                    <span className="text-primary" aria-label="Đã chọn">
                      <Icon name="check" strokeWidth={2.4} />
                    </span>
                  )}
                </Row>
              </Link>
            );
          })}
        </div>
      ))}
      {later.length > 0 && (
        <p className="meta">
          Các ngày sau: {later.length} bữa đã đặt
          {later.some((o) => o.needsReview) && `, ${later.filter((o) => o.needsReview).length} cần chọn lại`}
        </p>
      )}

      <div className="mt-auto grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <ActBtn href={`${ctx.roomBase}&man=che-do`} icon="edit">
          Đổi chế độ ăn
        </ActBtn>
        <ActBtn href={firstOrder ? `${ctx.roomBase}&man=sua&phieu=${firstOrder.orderId}` : "#"} icon="list" disabled={!firstOrder}>
          Sửa phiếu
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
    <>
      <Header title={`Nhận bệnh nhân · Phòng ${ctx.room.roomCode}`} meta="Phòng đang trống" back={ctx.base} />
      <AdmitForm
        roomId={ctx.room.roomId}
        department={ctx.room.department}
        room={`${ctx.room.roomCode}${ctx.room.tier !== "THUONG" ? ` · ${TIER_LABEL[ctx.room.tier]}` : ""}`}
        suggestedLabel={suggestion}
        today={vnToday()}
        diets={ctx.diets.map((d) => ({ code: d.code, name: d.name, bar: dietStyle(d.code).bar }))}
        tags={ctx.tags}
      />
    </>
  );
}

/** "Bệnh nhân A · 2400123456 · Nữ, 34 tuổi". Lượt cũ chưa có PID thì chỉ hiện nhãn. */
function patientLine(a: { label: string; pid: string | null; gender: "NAM" | "NU" | null; birthDate: Date | null }) {
  const bits = [a.label];
  if (a.pid) bits.push(a.pid);
  if (a.gender || a.birthDate) bits.push([a.gender && GENDER_LABEL[a.gender], a.birthDate && `${ageOn(a.birthDate)}\u00a0tuổi`].filter(Boolean).join(", "));
  return bits.join(" · ");
}

// ------------------------------------------------------------------ DD04 đổi chế độ ăn

export async function DietScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const open = (await upcomingOrders(db, { admissionId: a.id })).filter((o) => !o.locked);
  return (
    <ActionForm action={updateDietAction} notice="page" className="flex flex-1 flex-col gap-4">
      <Header title={`Đổi chế độ ăn · Phòng ${ctx.room.roomCode}`} meta={`${a.label} · đang ${a.dietName}`} back={ctx.roomBase} />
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
            <span className="text-[17px] font-semibold text-d-dtd">Đổi chế độ thì {open.length} phiếu chưa chốt sẽ cần chọn lại món</span>
            <span className="meta">PVP sẽ hỏi lại món</span>
          </div>
          {open.slice(0, 6).map((o, i) => (
            <Row key={o.orderId} cols="100px minmax(0,1fr) auto" last={i === Math.min(open.length, 6) - 1}>
              <span className="text-[15px] text-muted">
                {MEAL_LABEL[o.meal]} {o.serviceDate.slice(8, 10)}/{o.serviceDate.slice(5, 7)}
              </span>
              <span className="truncate text-[17px]">{o.patientDish}</span>
              <span className="pill pill-warn">Chọn lại</span>
            </Row>
          ))}
          {open.length > 6 && <p className="meta pb-3">và {open.length - 6} phiếu khác</p>}
        </section>
      )}
      <StickyBar>
        <LockNote>Bữa đã chốt giữ nguyên</LockNote>
        <SubmitWhenChanged className="min-h-[60px] px-8">Lưu chế độ ăn</SubmitWhenChanged>
      </StickyBar>
    </ActionForm>
  );
}

// ------------------------------------------------------------------ DD05 sửa phiếu (sau giờ chốt)

/** Lựa chọn của bữa, kèm cảnh báo chế độ ăn và kiêng khem (theo thẻ thành phần bếp gắn). */
async function dishChoices(a: NonNullable<Room["admission"]>, date: string, meal: Meal): Promise<DishChoice[]> {
  const track = await admissionTrack(db, a.id);
  const menu = (await mealOptions(db, { date, track, meals: [meal] })).get(meal) ?? [];
  return menu.map((m) => ({
    dishId: m.dishId,
    name: m.name,
    kind: m.kind,
    components: m.components,
    standing: m.standing,
    warn: [...(m.diets.length > 0 && !m.diets.includes(a.dietCode) ? [`Không hợp ${a.dietName}`] : []), ...traitConflicts(m, a.restrictions)],
  }));
}

function dayText(date: string) {
  return date === vnToday() ? `hôm nay ${date.slice(8, 10)}/${date.slice(5, 7)}` : shortDay(date);
}

export async function EditOrderScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const orders = await upcomingOrders(db, { admissionId: a.id });
  const o = orders.find((x) => String(x.orderId) === ctx.sp.phieu) ?? orders.find((x) => x.locked) ?? orders[0];
  if (!o) {
    return (
      <>
        <Header title={`Sửa phiếu · Phòng ${ctx.room.roomCode}`} back={ctx.roomBase} backLabel="Quay lại" />
        <EmptyState icon="list" title="Chưa có phiếu nào từ hôm nay">
          Bấm Đặt giúp ở bữa chưa đặt trong chi tiết phòng
        </EmptyState>
      </>
    );
  }
  const dishes = await dishChoices(a, o.serviceDate, o.meal);
  return (
    <>
      <Header
        title={`Sửa phiếu · Phòng ${ctx.room.roomCode}`}
        meta={`Bữa ${MEAL_LABEL[o.meal].toLowerCase()} ${dayText(o.serviceDate)}${o.cutoffAt ? ` · ${o.locked ? "đã chốt" : "chốt"} ${vnTime(o.cutoffAt)}` : ""}`}
        back={ctx.roomBase}
      />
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
              {x.needsReview && <span aria-label="cần chọn lại" className="size-2 rounded-full bg-d-dtd" />}
            </Link>
          ))}
        </div>
      )}
      <div className="note flex items-center gap-2.5">
        <Icon name={o.locked ? "lock" : "list"} size={20} />
        <span className="text-[15px]">
          Đang là <b>{o.patientDish}</b>
          {o.locked ? " · bếp đã nhận, đổi phải có lý do" : " · chưa chốt, đổi tự do"}
          {o.guests > 0 && ` · khách × ${o.guests} giữ nguyên`}
        </span>
      </div>
      <OrderForm
        key={o.orderId}
        action={editOrderAction}
        hidden={{ orderId: o.orderId, version: o.version }}
        dishes={dishes}
        current={o.patientDishId}
        locked={o.locked}
        submitLabel="Gửi bếp"
        footNote={o.locked ? "Bếp thấy lý do trong mục Đã đổi sau khi in" : "Bữa chưa chốt, bếp nhận theo giờ chốt như thường"}
      />
    </>
  );
}

/** Điều dưỡng đặt giúp bữa chưa đặt (còn trước giờ chốt). */
export async function PlaceOrderScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const date = ctx.sp.ngay && /^\d{4}-\d{2}-\d{2}$/.test(ctx.sp.ngay) ? ctx.sp.ngay : vnToday();
  const meal = MEALS.find((m) => m === ctx.sp.bua) ?? "TRUA";
  const day = await patientDay(db, { admissionId: a.id, dietCode: a.dietCode, date });
  const slot = day.find((x) => x.meal === meal)!;
  const title = `Đặt giúp · Phòng ${ctx.room.roomCode}`;
  if (slot.order || slot.locked) {
    return (
      <>
        <Header title={title} back={ctx.roomBase} backLabel="Quay lại" />
        <EmptyState icon="list" title={slot.order ? "Bữa này đã có phiếu" : "Bữa này đã qua giờ chốt"}>
          {slot.order ? "Mở phiếu ở chi tiết phòng để sửa" : "Không đặt mới được sau giờ chốt"}
        </EmptyState>
      </>
    );
  }
  const dishes = await dishChoices(a, date, meal);
  return (
    <>
      <Header title={title} meta={`${a.label} · bữa ${MEAL_LABEL[meal].toLowerCase()} ${dayText(date)} · chốt ${vnTime(slot.cutoffAt)}`} back={ctx.roomBase} />
      <OrderForm
        action={placeOrderAction}
        hidden={{ admissionId: a.id, date, meal }}
        dishes={dishes}
        current={null}
        locked={false}
        submitLabel="Đặt và gửi bếp"
        footNote="Đặt thay người bệnh, ghi lại là điều dưỡng đặt giúp"
      />
    </>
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
            {pidVerifyCode(a.pid) === a.verifyCode ? "4 số cuối PID" : "Mã ngẫu nhiên"} · cấp lúc {vnTime(a.codeIssuedAt)} · {dm(a.codeIssuedAt)}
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
              <a href={url} target="_blank" rel="noreferrer" className="meta inline-flex min-h-11 items-center break-all text-primary print:hidden">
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
              body: <span className="text-[17px]">Mã mới là 4 số ngẫu nhiên, không theo PID nữa. Mã cũ hết hiệu lực ngay, máy đang dùng mã cũ phải nhập lại. Đưa mã mới cho người nhà.</span>,
              confirmLabel: "Cấp mã mới",
              danger: false,
              note: "Sau khi cấp, không quay lại được mã theo PID.",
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
            <div className="body">Mã ban đầu là 4 số cuối PID. Khi người ngoài biết mã thì cấp mã mới: mã chuyển sang 4 số ngẫu nhiên, mã cũ hết hiệu lực ngay.</div>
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
    where: { active: true, admissions: { none: { dischargedAt: null } } },
    orderBy: { code: "asc" },
  });
  const byDept = new Map<number, typeof empty>();
  for (const r of empty) byDept.set(r.departmentId, [...(byDept.get(r.departmentId) ?? []), r]);
  const den = ctx.departments.find((d) => String(d.id) === ctx.sp.den) ?? ctx.departments.find((d) => d.id === ctx.deptId)!;
  const moving = (await upcomingOrders(db, { admissionId: a.id })).length;
  return (
    <>
      <Header title={`Chuyển phòng · Phòng ${ctx.room.roomCode}`} meta={`${a.label} · ${a.dietName}`} back={ctx.roomBase} />
      <TransferForm
        key={den.id}
        action={transferAction}
        admissionId={a.id}
        deptId={den.id}
        departments={ctx.departments.map((d) => ({
          id: d.id,
          name: d.name,
          ...deptLines({ floor: d.floor, rooms: byDept.get(d.id)?.length ?? 0 }, "phòng trống"),
          href: `${ctx.roomBase}&man=chuyen&den=${d.id}`,
        }))}
        rooms={(byDept.get(den.id) ?? []).map((r) => ({ id: r.id, code: r.code }))}
        fromCode={ctx.room.roomCode}
        moving={moving}
      />
    </>
  );
}

// ------------------------------------------------------------------ DD02 hủy giúp khi ra viện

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
      <details className="more">
        <summary>Khi nào dùng?</summary>
        <div className="body">Khi người bệnh nhờ hủy giúp. Chưa nối OH nên hệ thống không tự biết ai ra viện. Phiếu không hủy vẫn tính phí.</div>
      </details>
      <DischargeTime
        planned={planned}
        footer={
          <StickyBar>
            <span className="num text-[17px]">
              Hủy được <b>{cancellable}</b> phiếu · Giữ <b>{orders.length - cancellable}</b> phiếu
            </span>
            <SubmitButton variant="danger" className="min-h-16 px-7">
              {cancellable ? "Hủy giúp người bệnh" : "Ghi giờ ra viện"}
            </SubmitButton>
          </StickyBar>
        }
      >
        {orders.length ? <CancelRows orders={orders} /> : <p className="meta py-3">Không còn phiếu nào từ hôm nay.</p>}
      </DischargeTime>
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
