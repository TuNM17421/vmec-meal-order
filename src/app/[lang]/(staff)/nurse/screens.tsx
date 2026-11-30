// Các màn bên phải của trang điều dưỡng, theo canvas DD01–DD08.

import { Seg } from "@/app/[lang]/_components/seg";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { GENDER_LABEL, ageOn, isPidCode, pidVerifyCode, wardRooms } from "@/server/admissions";
import { admissionTrack, mealOptions } from "@/server/options";
import { upcomingOrders, type UpcomingOrder } from "@/server/orders";
import { patientDay } from "@/server/patient";
import { traitConflicts } from "@/server/traits";
import { addDays, shortDay, toServiceDate, vnDayMonth, vnTime, vnToday } from "@/server/time";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { dietStyle } from "@/app/[lang]/_components/diet";
import { Icon, type IconName } from "@/app/[lang]/_components/icons";
import { EmptyState } from "@/app/[lang]/_components/states";
import { qrSvg, roomUrl } from "@/server/qr";
import { PrintButton } from "./print-button";
import { EditPatientForm } from "./edit-patient";
import { AdmitForm, StickyBar } from "./patient-fields";
import { DischargeTime, OrderForm, SubmitWhenChanged, TransferForm, type DishChoice } from "./forms";
import {
  cancelUpcomingAction,
  confirmDischargeAction,
  dischargeCancelAction,
  editOrderAction,
  grantEditAction,
  placeOrderAction,
  resetCodeAction,
  transferAction,
  unlockCodeAction,
  updateDietAction,
} from "./actions";
import { deptLines } from "@/app/[lang]/_components/dept";
import { getExtracted, getLocale } from "next-intl/server";
import { useExtracted, useLocale } from "next-intl";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";
import { useMealText } from "@/app/[lang]/_components/meal-text";
import { tr } from "@/i18n/server-text";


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
  isAdmin: boolean;
  sp: { orderId?: string; to?: string; admissionId?: string; date?: string; meal?: string };
  usedLabels: string[];
};

const MEALS: Meal[] = ["SANG", "TRUA", "TOI"];

function Header({ title, meta, back, backLabel, right }: { title: ReactNode; meta?: ReactNode; back?: string; backLabel?: string; right?: ReactNode }) {
  const t = useExtracted();
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="num text-2xl leading-8 font-semibold">{title}</h1>
        {meta && <span className="meta num">{meta}</span>}
      </div>
      {right}
      {back && (
        <Link href={back} className="btn btn-ghost min-h-12 shrink-0 no-underline">
          {backLabel ?? t("Hủy bỏ")}
        </Link>
      )}
    </div>
  );
}

function Sec({ title, children, required }: { title: string; children: ReactNode; required?: boolean }) {
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="mb-2.5 text-lg leading-6 font-bold">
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

function Row({ cols = "minmax(56px,max-content) minmax(0,1fr) auto", last, children }: { cols?: string; last?: boolean; children: ReactNode }) {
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
  const cls = `flex min-h-[60px] w-full items-center gap-3 rounded-ctl border-[1.5px] px-4 py-2 text-left text-lg font-semibold no-underline ${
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
export function nextLabel(used: Set<string>): string {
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
  const t = await getExtracted();
  const mt = await getMealText();
  const today = vnToday();
  const tomorrow = addDays(today, 1);
  const [orders, ...days] = await Promise.all([
    upcomingOrders(db, { admissionId: a.id }),
    patientDay(db, { admissionId: a.id, dietCode: a.dietCode, date: today }),
    patientDay(db, { admissionId: a.id, dietCode: a.dietCode, date: tomorrow }),
  ]);
  const review = orders.filter((o) => o.needsReview && !o.locked);
  const later = orders.filter((o) => o.serviceDate > tomorrow);
  const dietName = a.dietName;

  // Một ngày một lúc (Hôm nay / Ngày mai), ba thẻ bữa; việc khác ở cột phải (DD-11b).
  const di = ctx.sp.date === tomorrow ? 1 : 0;
  const date = di ? tomorrow : today;
  const dayHref = (i: number) => (i ? `${ctx.roomBase}&date=${tomorrow}` : ctx.roomBase);

  return (
    <div className="grid flex-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex min-w-0 flex-col gap-3">
        <span className="meta num">
          {[await patientLine(a), t("vào viện {date}", { date: dm(a.admittedAt) })].filter(Boolean).join(" · ")}
          {a.plannedDischargeAt && <> · {t("ra viện dự kiến {at}", { at: vnTime(a.plannedDischargeAt) })}</>}
        </span>

        {review.length > 0 && (
          <div className="note flex flex-col gap-1 border border-d-dtd/40 bg-d-dtd-soft">
            <b className="flex items-center gap-2 text-lg text-d-dtd">
              <Icon name="warn" size={20} />
              {t("{n, plural, other {# phiếu}} cần chọn lại món", { n: review.length })}
            </b>
            <span className="text-base">
              {t("Bếp đổi thực đơn hoặc chế độ ăn vừa đổi nên món đã chọn không còn hợp. Phục vụ phòng sẽ hỏi lại khi đi lấy yêu cầu; điều dưỡng cũng có thể bấm vào bữa để chọn giúp:")}{" "}
              {review.slice(0, 4).map((o, i) => (
                <span key={o.orderId}>
                  {i > 0 && ", "}
                  <Link href={`${ctx.roomBase}&screen=edit&orderId=${o.orderId}`} className="font-semibold">
                    {mt.name(o.meal).toLowerCase()} {o.serviceDate === today ? t("hôm nay") : o.serviceDate === tomorrow ? t("mai") : `${o.serviceDate.slice(8, 10)}/${o.serviceDate.slice(5, 7)}`}
                  </Link>
                </span>
              ))}
              {review.length > 4 && ` ${t("và {n, plural, other {# phiếu khác}}", { n: review.length - 4 })}`}
            </span>
          </div>
        )}

        {a.plannedDischargeAt && (
          <ActionForm
            action={confirmDischargeAction}
            notice="page"
            confirm={{
              title: t("Xác nhận {name} đã rời phòng {code}?", { name: a.label, code: ctx.room.roomCode }),
              body: <span className="text-lg">{t("Phòng sẽ trống để nhận người mới. Phiếu chưa hủy vẫn nấu và tính phí.")}</span>,
              confirmLabel: t("Đã ra viện"),
              danger: false,
            }}
            className="note flex flex-wrap items-center justify-between gap-3"
          >
            <input type="hidden" name="admissionId" value={a.id} />
            <span className="text-base">
              {t.rich("Người bệnh báo ra viện lúc <b>{at}</b>. Khi đã rời phòng, xác nhận để nhận người mới.", { at: vnTime(a.plannedDischargeAt), b: (c) => <b className="num">{c}</b> })}
            </span>
            <SubmitButton variant="secondary" className="btn-sm">
              {t("Xác nhận đã ra viện")}
            </SubmitButton>
          </ActionForm>
        )}

        <Seg className="flex self-start seg" role="tablist" aria-label={t("Ngày")}>
          {[today, tomorrow].map((d, i) => (
            <Link
              key={d}
              role="tab"
              aria-selected={i === di}
              href={dayHref(i)}
              className={`num flex min-h-12 items-center rounded-ctl-in px-5 text-base font-semibold whitespace-nowrap no-underline ${i === di ? "bg-surface text-ink shadow-thumb" : "text-muted"}`}
            >
              {i ? t("Ngày mai {date}", { date: dm(toServiceDate(d)) }) : t("Hôm nay {date}", { date: dm(toServiceDate(d)) })}
            </Link>
          ))}
        </Seg>

        {MEALS.map((meal) => {
          const o = orders.find((x) => x.serviceDate === date && x.meal === meal);
          const slot = days[di].find((x) => x.meal === meal);
          if (!o) {
            const canPlace = slot && !slot.locked && slot.dishes.length > 0;
            return (
              <div
                key={meal}
                className={`flex flex-col gap-2 rounded-ctl px-4 py-3.5 ${canPlace ? "border-2 border-dashed border-d-dtd bg-d-dtd-soft/50" : "border-[1.5px] border-line bg-surface"}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b className="text-lg">{mt.name(meal)}</b>
                  {slot?.locked ? (
                    <LockNote>{t("Chưa đặt · đã chốt")}</LockNote>
                  ) : slot && !slot.dishes.length ? (
                    <span className="meta">{t("Bếp chưa đăng thực đơn")}</span>
                  ) : (
                    slot && <span className="num font-bold text-d-dtd">{t("Chưa đặt · chốt {at}", { at: vnTime(slot.cutoffAt) })}</span>
                  )}
                </div>
                {canPlace && (
                  <Link href={`${ctx.roomBase}&screen=order&date=${date}&meal=${meal}`} className="btn btn-pri min-h-12 self-start px-6 no-underline">
                    {t("Đặt giúp")}
                  </Link>
                )}
              </div>
            );
          }
          const bad = !suits(o, a.dietCode);
          return (
            <Link
              key={meal}
              href={`${ctx.roomBase}&screen=edit&orderId=${o.orderId}`}
              className={`flex flex-col gap-2 rounded-ctl border-[1.5px] bg-surface px-4 py-3.5 text-ink no-underline hover:border-primary ${o.needsReview ? "border-d-dtd" : "border-line"}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b className="text-lg">{mt.name(meal)}</b>
                {o.needsReview ? (
                  <span className="pill pill-warn">{t("Chọn lại")}</span>
                ) : o.locked ? (
                  <LockNote>{t("Đã chốt")}</LockNote>
                ) : (
                  <span className="flex items-center gap-1 text-sm font-semibold text-primary">
                    <Icon name="check" size={18} strokeWidth={2.4} />
                    {t("Đã chọn")}
                  </span>
                )}
              </div>
              <span className="text-base">
                {o.patientDish}
                {o.guests > 0 && <span className="meta"> · {t("khách × {n, number}", { n: o.guests })}</span>}
              </span>
              {bad && (
                <span className="flex items-center gap-1.5 text-sm font-semibold text-d-dtd">
                  <Icon name="warn" size={18} />
                  {t("Không hợp {diet}", { diet: dietName })}
                </span>
              )}
            </Link>
          );
        })}
        {later.length > 0 && (
          <p className="meta">
            {t("Các ngày sau: {n, plural, other {# bữa}} đã đặt", { n: later.length })}
            {later.some((o) => o.needsReview) && `, ${t("{n, number} cần chọn lại", { n: later.filter((o) => o.needsReview).length })}`}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <span className="text-sm font-bold tracking-[.04em] text-muted uppercase">{t("Việc khác")}</span>
        <ActBtn href={`${ctx.roomBase}&screen=diet`} icon="edit">
          {t("Đổi chế độ ăn, kiêng khem")}
        </ActBtn>
        {a.infoEditsLeft > 0 ? (
          <ActBtn href={`${ctx.roomBase}&screen=info`} icon="user">
            {t("Sửa thông tin")} <span className="pill pill-lock ml-auto">{t("còn {n, number} lần", { n: a.infoEditsLeft })}</span>
          </ActBtn>
        ) : (
          <ActBtn href={`${ctx.roomBase}&screen=info`} icon="user" disabled={!ctx.isAdmin}>
            <span className="flex flex-col">
              {t("Sửa thông tin")}
              <EditedNote at={a.infoEditedAt} by={await editorName(a.infoEditedById)} />
            </span>
          </ActBtn>
        )}
        <ActBtn href={`${ctx.roomBase}&screen=code`} icon="key">
          {t("Mã đặt món người nhà")} {a.locked && <span className="pill pill-off ml-auto">{t("Đang khóa")}</span>}
        </ActBtn>
        <ActBtn href={`${ctx.roomBase}&screen=transfer`} icon="swap">
          {t("Chuyển phòng")}
        </ActBtn>
        <ActBtn href={`${ctx.roomBase}&screen=discharge`} icon="exit" danger>
          {t("Báo ra viện, hủy giúp")}
        </ActBtn>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ DD03 nhận bệnh nhân

async function editorName(id: number | null) {
  return id ? ((await db.staffUser.findUnique({ where: { id }, select: { displayName: true } }))?.displayName ?? null) : null;
}

function EditedNote({ at, by }: { at: Date | null; by: string | null }) {
  const t = useExtracted();
  if (!at) return null;
  const time = `${vnTime(at)} ${dm(at)}`;
  return <span className="meta font-normal">{by ? t("Đã sửa {at} bởi {name}", { at: time, name: by }) : t("Đã sửa {at}", { at: time })}</span>;
}

/** Sửa thông tin nhập sai (một lần). Hết lượt thì chỉ quản trị thấy nút mở thêm. */
export async function EditInfoScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const t = await getExtracted();
  const head = <Header title={t("Sửa thông tin · Phòng {code}", { code: ctx.room.roomCode })} back={a.infoEditsLeft > 0 ? undefined : ctx.roomBase} backLabel={t("Quay lại")} />;
  if (a.infoEditsLeft > 0) {
    return (
      <>
        {head}
        <EditPatientForm
          key={a.id}
          admissionId={a.id}
          current={{ pid: a.pid ?? "", fullName: a.fullName ?? "", gender: a.gender ?? "", birthDate: a.birthDate ?? "" }}
          codeFollowsPid={isPidCode(a)}
          today={vnToday()}
          cancelHref={ctx.roomBase}
        />
      </>
    );
  }
  return (
    <>
      {head}
      <EditedNote at={a.infoEditedAt} by={await editorName(a.infoEditedById)} />
      <p className="text-lg">{t("Đã dùng hết lượt sửa. Cần sửa nữa thì nhờ quản trị mở thêm.")}</p>
      {ctx.isAdmin && (
        <ActionForm action={grantEditAction} notice="page" className="flex flex-col items-start gap-4">
          <input type="hidden" name="admissionId" value={a.id} />
          <Sec title={t("Lý do mở thêm lượt")} required>
            <div className="flex flex-wrap gap-2">
              {Object.entries({ STILL_WRONG: t("Lần sửa trước vẫn sai"), NEW_INFO: t("Có thông tin xác minh mới") }).map(([k, name]) => (
                <label key={k} className="chip">
                  <input type="radio" name="reason" value={k} required className="sr-only" />
                  {name}
                </label>
              ))}
            </div>
          </Sec>
          <SubmitButton>{t("Mở thêm một lượt sửa")}</SubmitButton>
        </ActionForm>
      )}
    </>
  );
}

/** Tiêu đề "Nhận bệnh nhân", mã phòng và nhãn sẽ đặt đã ở thanh trên và thanh phòng (DD-11a). */
export function AdmitScreen({ ctx, suggestion }: { ctx: Ctx; suggestion: string }) {
  return (
    <>
      <AdmitForm
        roomId={ctx.room.roomId}
        cancelHref={ctx.base}
        suggestedLabel={suggestion}
        today={vnToday()}
        diets={ctx.diets.map((d) => ({ code: d.code, name: d.name, bar: dietStyle(d.code).bar }))}
        tags={ctx.tags}
      />
    </>
  );
}

/** "Nguyễn Văn An · 240012345 · Nữ, 34 tuổi". Lượt cũ chưa có họ tên, PID thì bỏ phần đó; không có gì thì rỗng. */
async function patientLine(a: { fullName: string | null; pid: string | null; gender: "NAM" | "NU" | null; birthDate: string | null }) {
  const t = await getExtracted();
  const locale = await getLocale();
  const bits: string[] = [];
  if (a.fullName) bits.push(a.fullName);
  if (a.pid) bits.push(a.pid);
  if (a.gender || a.birthDate) bits.push([a.gender && tr(locale, GENDER_LABEL[a.gender]), a.birthDate && t("{n, plural, other {#\u00a0tuổi}}", { n: ageOn(a.birthDate) })].filter(Boolean).join(", "));
  return bits.join(" · ");
}

// ------------------------------------------------------------------ DD04 đổi chế độ ăn

export async function DietScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const open = (await upcomingOrders(db, { admissionId: a.id })).filter((o) => !o.locked);
  const t = await getExtracted();
  const mt = await getMealText();
  return (
    <ActionForm action={updateDietAction} notice="page" className="flex flex-1 flex-col gap-4">
      <Header title={t("Đổi chế độ ăn · Phòng {code}", { code: ctx.room.roomCode })} meta={t("{name} · đang {diet}", { name: a.label, diet: a.dietName })} back={ctx.roomBase} />
      <input type="hidden" name="admissionId" value={a.id} />
      <Sec title={t("Chế độ ăn mới")} required>
        <DietChips diets={ctx.diets} value={a.dietCode} />
      </Sec>
      <Sec title={t("Kiêng khem, dị ứng")}>
        <TagChips tags={ctx.tags} checked={a.restrictions} />
      </Sec>
      {open.length > 0 && (
        <section className="rounded-2xl border-2 border-d-dtd bg-surface px-[18px] py-1">
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 pb-1">
            <span className="text-lg font-semibold text-d-dtd">{t("Đổi chế độ thì {n, plural, other {# phiếu}} chưa chốt sẽ cần chọn lại món", { n: open.length })}</span>
            <span className="meta">{t("PVP sẽ hỏi lại món")}</span>
          </div>
          {open.slice(0, 6).map((o, i) => (
            <Row key={o.orderId} cols="100px minmax(0,1fr) auto" last={i === Math.min(open.length, 6) - 1}>
              <span className="text-base text-muted">
                {mt.name(o.meal)} {o.serviceDate.slice(8, 10)}/{o.serviceDate.slice(5, 7)}
              </span>
              <span className="truncate text-lg">{o.patientDish}</span>
              <span className="pill pill-warn">{t("Chọn lại")}</span>
            </Row>
          ))}
          {open.length > 6 && <p className="meta pb-3">{t("và {n, plural, other {# phiếu khác}}", { n: open.length - 6 })}</p>}
        </section>
      )}
      <StickyBar>
        <LockNote>{t("Bữa đã chốt giữ nguyên")}</LockNote>
        <SubmitWhenChanged className="min-h-[60px] px-8">{t("Lưu chế độ ăn")}</SubmitWhenChanged>
      </StickyBar>
    </ActionForm>
  );
}

// ------------------------------------------------------------------ DD05 sửa phiếu (sau giờ chốt)

/** Lựa chọn của bữa, kèm cảnh báo chế độ ăn và kiêng khem (theo thẻ thành phần bếp gắn). */
async function dishChoices(a: NonNullable<Room["admission"]>, date: string, meal: Meal): Promise<DishChoice[]> {
  const t = await getExtracted();
  const locale = await getLocale();
  const track = await admissionTrack(db, a.id);
  const menu = (await mealOptions(db, { date, track, meals: [meal] })).get(meal) ?? [];
  return menu.map((m) => ({
    dishId: m.dishId,
    name: m.name,
    kind: m.kind,
    components: m.components,
    standing: m.standing,
    warn: [...(m.diets.length > 0 && !m.diets.includes(a.dietCode) ? [t("Không hợp {diet}", { diet: a.dietName })] : []), ...traitConflicts(m, a.restrictions).map((r) => tr(locale, r))],
  }));
}

async function dayText(date: string) {
  const t = await getExtracted();
  const locale = await getLocale();
  return date === vnToday() ? t("hôm nay {date}", { date: `${date.slice(8, 10)}/${date.slice(5, 7)}` }) : shortDay(date, locale);
}

export async function EditOrderScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const orders = await upcomingOrders(db, { admissionId: a.id });
  const t = await getExtracted();
  const mt = await getMealText();
  const o = orders.find((x) => String(x.orderId) === ctx.sp.orderId) ?? orders.find((x) => x.locked) ?? orders[0];
  if (!o) {
    return (
      <>
        <Header title={t("Sửa phiếu · Phòng {code}", { code: ctx.room.roomCode })} back={ctx.roomBase} backLabel={t("Quay lại")} />
        <EmptyState icon="list" title={t("Chưa có phiếu nào từ hôm nay")}>
          {t("Bấm Đặt giúp ở bữa chưa đặt trong chi tiết phòng")}
        </EmptyState>
      </>
    );
  }
  const dishes = await dishChoices(a, o.serviceDate, o.meal);
  return (
    <>
      <Header
        title={t("Sửa phiếu · Phòng {code}", { code: ctx.room.roomCode })}
        meta={`${mt.title(o.meal)} ${await dayText(o.serviceDate)}${o.cutoffAt ? ` · ${o.locked ? t("đã chốt {at}", { at: vnTime(o.cutoffAt) }) : t("chốt {at}", { at: vnTime(o.cutoffAt) })}` : ""}`}
        back={ctx.roomBase}
      />
      {orders.length > 1 && (
        <div className="flex flex-wrap gap-2" aria-label={t("Chọn phiếu")}>
          {orders.slice(0, 9).map((x) => (
            <Link
              key={x.orderId}
              href={`${ctx.roomBase}&screen=edit&orderId=${x.orderId}`}
              className={`chip min-h-10 px-3.5 text-sm no-underline ${x.orderId === o.orderId ? "on" : ""}`}
            >
              {x.locked && <Icon name="lock" size={14} />}
              {mt.name(x.meal)} {x.serviceDate.slice(8, 10)}/{x.serviceDate.slice(5, 7)}
              {x.needsReview && <span aria-label={t("cần chọn lại")} className="size-2 rounded-full bg-d-dtd" />}
            </Link>
          ))}
        </div>
      )}
      <div className="note flex items-center gap-2.5">
        <Icon name={o.locked ? "lock" : "list"} size={20} />
        <span className="text-base">
          {t.rich("Đang là <b>{dish}</b>", { dish: o.patientDish, b: (c) => <b>{c}</b> })}
          {o.locked ? ` · ${t("bếp đã nhận, đổi phải có lý do")}` : ` · ${t("chưa chốt, đổi tự do")}`}
          {o.guests > 0 && ` · ${t("khách × {n, number} giữ nguyên", { n: o.guests })}`}
        </span>
      </div>
      <OrderForm
        key={o.orderId}
        action={editOrderAction}
        hidden={{ orderId: o.orderId, version: o.version }}
        dishes={dishes}
        current={o.patientDishId}
        locked={o.locked}
        submitLabel={t("Gửi bếp")}
        footNote={o.locked ? t("Bếp thấy lý do trong mục Đã đổi sau khi in") : t("Bữa chưa chốt, bếp nhận theo giờ chốt như thường")}
      />
    </>
  );
}

/** Điều dưỡng đặt giúp bữa chưa đặt (còn trước giờ chốt). */
export async function PlaceOrderScreen({ ctx }: { ctx: Ctx }) {
  const a = ctx.room.admission!;
  const date = ctx.sp.date && /^\d{4}-\d{2}-\d{2}$/.test(ctx.sp.date) ? ctx.sp.date : vnToday();
  const meal = MEALS.find((m) => m === ctx.sp.meal) ?? "TRUA";
  const day = await patientDay(db, { admissionId: a.id, dietCode: a.dietCode, date });
  const slot = day.find((x) => x.meal === meal)!;
  const t = await getExtracted();
  const mt = await getMealText();
  const title = t("Đặt giúp · Phòng {code}", { code: ctx.room.roomCode });
  if (slot.order || slot.locked) {
    return (
      <>
        <Header title={title} back={ctx.roomBase} backLabel={t("Quay lại")} />
        <EmptyState icon="list" title={slot.order ? t("Bữa này đã có phiếu") : t("Bữa này đã qua giờ chốt")}>
          {slot.order ? t("Mở phiếu ở chi tiết phòng để sửa") : t("Không đặt mới được sau giờ chốt")}
        </EmptyState>
      </>
    );
  }
  const dishes = await dishChoices(a, date, meal);
  return (
    <>
      <Header title={title} meta={`${a.label} · ${mt.title(meal).toLowerCase()} ${await dayText(date)} · ${t("chốt {at}", { at: vnTime(slot.cutoffAt) })}`} back={ctx.roomBase} />
      <OrderForm
        action={placeOrderAction}
        hidden={{ admissionId: a.id, date, meal }}
        dishes={dishes}
        current={null}
        locked={false}
        submitLabel={t("Đặt và gửi bếp")}
        footNote={t("Đặt thay người bệnh, ghi lại là điều dưỡng đặt giúp")}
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
  const t = await getExtracted();
  return (
    <>
      <Header
        title={t("Mã đặt món · Phòng {code}", { code: ctx.room.roomCode })}
        meta={t("{name} · cho người bệnh và người nhà", { name: a.label })}
        back={ctx.roomBase}
        backLabel={t("Xong")}
      />
      {a.lockedUntil && (
        <ActionForm action={unlockCodeAction} notice="page" className="alert-danger items-center">
          <input type="hidden" name="admissionId" value={a.id} />
          <Icon name="lock" size={28} />
          <div className="flex flex-1 flex-col">
            <b className="text-lg">{t("Đang khóa do nhập sai 5 lần")}</b>
            <span className="num text-base">{t("Tự mở lúc {at}", { at: vnTime(a.lockedUntil) })}</span>
          </div>
          <SubmitButton variant="danger" className="min-h-12">
            {t("Mở khóa ngay")}
          </SubmitButton>
        </ActionForm>
      )}
      <div className="flex flex-col items-stretch gap-5 sm:flex-row">
        <div className="card flex flex-1 flex-col items-center gap-2.5 border-primary bg-primary-soft p-6 print:border-0">
          <span className="meta">{t("Phòng {code} · mã 4 số", { code: ctx.room.roomCode })}</span>
          <div className="flex gap-3" aria-label={t("Mã {code}", { code: a.verifyCode.split("").join(" ") })}>
            {a.verifyCode.split("").map((c, i) => (
              <span key={i} className="num flex h-[84px] w-[72px] items-center justify-center rounded-ctl border-2 border-line bg-surface text-4xl font-bold">
                {c}
              </span>
            ))}
          </div>
          <span className="meta num">
            {pidVerifyCode(a.pid) === a.verifyCode ? t("4 số cuối PID") : t("Mã ngẫu nhiên")} · {t("cấp lúc {at}", { at: vnTime(a.codeIssuedAt) })} · {dm(a.codeIssuedAt)}
          </span>
          <div className="mt-2 flex items-center gap-4 border-t border-line pt-4">
            <span
              role="img"
              aria-label={t("Mã QR phòng {code}", { code: ctx.room.roomCode })}
              className="block size-[132px] flex-none overflow-hidden rounded-lg bg-surface [&>svg]:size-full"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <span className="flex flex-col gap-1 text-base">
              <b>{t("Quét mã QR dán ở phòng")}</b>
              <span className="text-muted">{t("rồi nhập 4 số trên. Dùng Wi-Fi bệnh viện.")}</span>
              <a href={url} target="_blank" rel="noreferrer" className="meta inline-flex min-h-11 items-center break-all text-primary print:hidden">
                {t("Mở trang người nhà")}
              </a>
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2.5 sm:w-[300px] print:hidden">
          <PrintButton />
          <Link href={`/nurse/qr-codes?departmentId=${ctx.deptId}&room=${ctx.room.roomId}`} className="btn btn-ghost w-full justify-start">
            <Icon name="grid" />
            {t("In tờ QR dán phòng")}
          </Link>
          <ActionForm
            action={resetCodeAction}
            notice="page"
            confirm={{
              title: t("Cấp mã mới cho phòng {code}?", { code: ctx.room.roomCode }),
              body: <span className="text-lg">{t("Mã mới là 4 số ngẫu nhiên, không theo PID nữa. Mã cũ hết hiệu lực ngay, máy đang dùng mã cũ phải nhập lại. Đưa mã mới cho người nhà.")}</span>,
              confirmLabel: t("Cấp mã mới"),
              danger: false,
              note: t("Sau khi cấp, không quay lại được mã theo PID."),
            }}
          >
            <input type="hidden" name="admissionId" value={a.id} />
            <SubmitButton variant="secondary" pendingText={t("Đang cấp…")} className="w-full justify-start">
              <Icon name="refresh" />
              {t("Cấp mã mới")}
            </SubmitButton>
          </ActionForm>
          <details className="more">
            <summary>{t("Khi nào cấp mã mới?")}</summary>
            <div className="body">{t("Mã ban đầu là 4 số cuối PID. Khi người ngoài biết mã thì cấp mã mới: mã chuyển sang 4 số ngẫu nhiên, mã cũ hết hiệu lực ngay.")}</div>
          </details>
        </div>
      </div>
      <p className="meta mt-auto">{t("Mã hết hiệu lực khi người bệnh ra viện")}</p>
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
  const den = ctx.departments.find((d) => String(d.id) === ctx.sp.to) ?? ctx.departments.find((d) => d.id === ctx.deptId)!;
  const moving = (await upcomingOrders(db, { admissionId: a.id })).length;
  const t = await getExtracted();
  const locale = await getLocale();
  return (
    <>
      <Header title={t("Chuyển phòng · Phòng {code}", { code: ctx.room.roomCode })} meta={`${a.label} · ${a.dietName}`} back={ctx.roomBase} />
      <TransferForm
        key={den.id}
        action={transferAction}
        admissionId={a.id}
        deptId={den.id}
        departments={ctx.departments.map((d) => ({
          id: d.id,
          name: d.name,
          ...deptLines({ floor: d.floor, rooms: byDept.get(d.id)?.length ?? 0 }, t("phòng trống"), locale),
          href: `${ctx.roomBase}&screen=transfer&to=${d.id}`,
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
  const t = useExtracted();
  return o.locked ? (
    <LockNote>{t("Đã chốt · tính phí")}</LockNote>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted">
      <Icon name="clock" size={16} />
      <span className="num">{t("Chốt {at}", { at: o.cutoffAt ? `${vnTime(o.cutoffAt)}${o.serviceDate !== vnToday() ? ` ${dm(o.cutoffAt)}` : ""}` : "?" })}</span>
    </span>
  );
}

function CancelRows({ orders }: { orders: UpcomingOrder[] }) {
  const t = useExtracted();
  const locale = useLocale();
  const mt = useMealText();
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
          <span className="text-base text-muted">
            {mt.name(o.meal)} {o.serviceDate === today ? t("hôm nay") : o.serviceDate === tomorrow ? t("mai") : shortDay(o.serviceDate, locale).replace(/^\S+ /, "")}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className={`truncate text-lg ${o.locked ? "text-muted" : "group-has-checked:text-muted group-has-checked:line-through"}`}>
              {o.patientDish}
              {o.guests > 0 && ` · ${t("khách × {n, number}", { n: o.guests })}`}
            </span>
            <OrderStatus o={o} />
          </span>
          {o.locked ? (
            <span className="pill pill-lock">{t("Giữ")}</span>
          ) : (
            <>
              <span className="pill pill-off hidden group-has-checked:inline-flex">{t("Hủy")}</span>
              <span className="pill pill-lock group-has-checked:hidden">{t("Giữ")}</span>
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
  const t = await getExtracted();
  return (
    <ActionForm
      action={dischargeCancelAction}
      notice="page"
      confirm={{
        title: t("Hủy các bữa đã chọn của phòng {code}?", { code: ctx.room.roomCode }),
        body: (
          <div className="flex flex-col gap-1.5">
            <span className="text-lg">{t("Bữa đã tick sẽ bị hủy, bữa đã chốt giữ nguyên và vẫn tính phí.")}</span>
          </div>
        ),
        confirmLabel: t("Hủy giúp người bệnh"),
      }}
      className="flex flex-1 flex-col gap-4"
    >
      <Header title={t("Hủy giúp người bệnh · Phòng {code}", { code: ctx.room.roomCode })} meta={`${a.label} · ${dm(new Date())}`} back={ctx.roomBase} backLabel={t("Quay lại")} />
      <input type="hidden" name="admissionId" value={a.id} />
      <details className="more">
        <summary>{t("Khi nào dùng?")}</summary>
        <div className="body">{t("Khi người bệnh nhờ hủy giúp. Chưa nối OH nên hệ thống không tự biết ai ra viện. Phiếu không hủy vẫn tính phí.")}</div>
      </details>
      <DischargeTime
        planned={planned}
        footer={
          <StickyBar>
            <span className="num text-lg">
              {t.rich("Hủy được <b>{n, number}</b> phiếu · Giữ <b>{keep, number}</b> phiếu", { n: cancellable, keep: orders.length - cancellable, b: (c) => <b>{c}</b> })}
            </span>
            <SubmitButton variant="danger" className="min-h-16 px-7">
              {cancellable ? t("Hủy giúp người bệnh") : t("Ghi giờ ra viện")}
            </SubmitButton>
          </StickyBar>
        }
      >
        {orders.length ? <CancelRows orders={orders} /> : <p className="meta py-3">{t("Không còn phiếu nào từ hôm nay.")}</p>}
      </DischargeTime>
    </ActionForm>
  );
}

// ------------------------------------------------------------------ DD08 hủy muộn sau khi đã ra viện

export async function LateCancelScreen({ ctx }: { ctx: Ctx }) {
  const gone = ctx.room.discharged.find((d) => String(d.id) === ctx.sp.admissionId) ?? ctx.room.discharged.find((d) => d.upcomingOrders > 0);
  const t = await getExtracted();
  if (!gone) {
    return (
      <>
        <Header title={t("Hủy muộn · Phòng {code}", { code: ctx.room.roomCode })} back={ctx.base} backLabel={t("Quay lại")} />
        <EmptyState title={t("Không còn phiếu nào phải hủy")} />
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
        title: t("Hủy các bữa đã chọn của phòng {code}?", { code: ctx.room.roomCode }),
        body: <span className="text-lg">{t("{name} đã ra viện. Bữa đã chốt giữ nguyên và vẫn tính phí.", { name: gone.label })}</span>,
        confirmLabel: t("Hủy các bữa đã chọn"),
      }}
      className="flex flex-1 flex-col gap-4"
    >
      <Header
        title={t("Hủy muộn · Phòng {code}", { code: ctx.room.roomCode })}
        meta={t("{name} · đã ra viện {at}", { name: gone.label, at: `${vnTime(gone.dischargedAt)} ${dm(gone.dischargedAt)}` })}
        back={ctx.room.admission ? ctx.roomBase : ctx.base}
        backLabel={t("Quay lại")}
        right={
          !ctx.room.admission ? (
            <Link href={`${ctx.roomBase}&screen=admit`} className="btn btn-ghost min-h-12 no-underline">
              {t("+ Nhận BN")}
            </Link>
          ) : undefined
        }
      />
      <input type="hidden" name="admissionId" value={gone.id} />
      <input type="hidden" name="reason" value="Người bệnh nhắc hủy sau khi ra viện" />
      <div className="alert-danger items-center">
        <Icon name="warn" size={26} />
        <span className="text-lg">
          {t.rich("<b>Còn {n, plural, other {# phiếu}} chưa hủy</b> · chưa ai hủy khi ra viện, vẫn tính phí nếu không hủy", { n: orders.length, b: (c) => <b>{c}</b> })}
        </span>
      </div>
      <CancelRows orders={orders} />
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
        <span className="meta">{t("Ghi lại: điều dưỡng hủy giúp, lý do người bệnh nhắc")}</span>
        <SubmitButton variant="danger" className="min-h-[60px] px-8" disabled={!cancellable}>
          {t("Hủy các bữa đã chọn")}
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
