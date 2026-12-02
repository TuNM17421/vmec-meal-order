"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/server/db";
import { OrderError } from "@/server/errors";
import { runAction, type ActionState } from "@/server/action-result";
import {
  copyFromToday,
  lastEditor,
  openPatientSession,
  patientCancel,
  patientDay,
  patientSaveOrder,
  patientUndoCancel,
} from "@/server/patient";
import { patientPath, requirePatient, setPatientCookie } from "@/server/patient-session";
import { rateMeal } from "@/server/feedback";
import { reportBug, snoozeSurvey, submitSurvey } from "@/server/app-feedback";
import { clientIp, codeByIp, codeOverall } from "@/server/rate-limit";
import { vnTime } from "@/server/time";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

const token = z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/);
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const meal = z.enum(["SANG", "TRUA", "TOI"]);
const id = z.coerce.number().int().positive();

export type CodeState = { ok: boolean; message: string; remaining?: number | null; locked?: boolean } | null;

/** BN01: nhập mã 4 số. Đúng mã thì mở phiên và vào tổng quan. */
export async function enterCodeAction(qrToken: string, _: CodeState, formData: FormData): Promise<CodeState> {
  const t = token.parse(qrToken);
  const tx = await getExtracted();
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  const code = String(formData.get("code") ?? "");
  if (!codeByIp(clientIp((await headers()).get("x-forwarded-for"))) || !codeOverall("all")) {
    return { ok: false, message: x("Hệ thống đang bận, thử lại sau một phút"), remaining: null };
  }
  try {
    const s = await openPatientSession(db, { qrToken: t, code });
    await setPatientCookie(t, s.token, s.expiresAt);
    return { ok: true, message: tx("Đã vào") };
  } catch (e) {
    if (!(e instanceof OrderError)) throw e;
    if (e.code === "LOCKED") {
      refresh();
      return { ok: false, message: x(e.message), locked: true };
    }
    if (e.code === "WRONG_CODE") {
      const remaining = (e.details as { remaining?: number | null } | undefined)?.remaining ?? null;
      return { ok: false, message: remaining === null ? x(e.message) : tx("Mã chưa đúng"), remaining };
    }
    // Phòng vừa trống hoặc QR không còn đúng: làm mới để hiện màn tương ứng.
    refresh();
    return { ok: false, message: x(e.message) };
  }
}

const saveInput = z.object({
  date: iso,
  meal,
  version: z.number().int().positive().nullable(),
  patientDishId: z.number().int().positive({ message: "Chưa chọn món cho người bệnh" }),
  tags: z.array(z.string().max(40)).max(20),
  choices: z.array(z.string().max(20)).max(5).optional(),
  note: z.string().trim().max(140).optional(),
  guests: z.array(z.object({ dishId: z.number().int().positive(), quantity: z.number().int().min(0).max(50) })).max(20),
  confirm: z.boolean().optional(),
  /** BN-03c: ký xác nhận khi thêm hoặc đổi suất khách. */
  signature: z.object({ signer: z.enum(["PATIENT", "FAMILY"]), path: z.string().max(60_000) }).nullable().optional(),
});

export type SaveInput = z.input<typeof saveInput>;

export type Draft = {
  version: number | null;
  patientDishId: number;
  tags: string[];
  /** Lựa chọn trong suất cơm (gạo lứt, sữa chua). */
  choices: string[];
  note: string;
  guests: Record<number, number>;
};

export type SaveResult =
  | { kind: "saved"; href: string }
  | { kind: "confirm"; guestTotal: number }
  | { kind: "sign"; guestTotal: number }
  | { kind: "conflict"; latest: Draft; who: string; at: string; pvp: boolean }
  | { kind: "error"; message: string };

/**
 * BN03: lưu phiếu một bữa. Trả về:
 * - confirm: trên 10 suất khách, cần bấm xác nhận (BN03b),
 * - conflict: người khác (thường là PVP) vừa sửa phiếu, kèm bản mới nhất để so (BN05).
 */
export async function saveMealAction(qrToken: string, raw: SaveInput): Promise<SaveResult> {
  const t = token.parse(qrToken);
  const p = await requirePatient(t);
  const tx = await getExtracted();
  const locale = await getLocale();
  const parsed = saveInput.safeParse(raw);
  if (!parsed.success) return { kind: "error", message: parsed.error.issues.map((i) => tr(locale, i.message)).join("; ") };
  const input = parsed.data;
  try {
    await patientSaveOrder(db, {
      admissionId: p.admissionId,
      serviceDate: input.date,
      meal: input.meal,
      expectedVersion: input.version,
      patientDishId: input.patientDishId,
      tags: input.tags,
      choices: input.choices,
      note: input.note,
      guests: input.guests,
      confirmLargeGuestCount: input.confirm,
      signature: input.signature,
    });
  } catch (e) {
    if (!(e instanceof OrderError)) throw e;
    if (e.code === "SIGNATURE_REQUIRED" && !input.signature) {
      return { kind: "sign", guestTotal: (e.details as { guestTotal?: number } | undefined)?.guestTotal ?? 0 };
    }
    if (e.code === "NEEDS_CONFIRMATION") {
      return { kind: "confirm", guestTotal: (e.details as { guestTotal: number }).guestTotal };
    }
    if (e.code === "VERSION_CONFLICT") {
      const day = await patientDay(db, { admissionId: p.admissionId, dietCode: p.dietCode, date: input.date });
      const o = day.find((m) => m.meal === input.meal)?.order;
      if (!o?.patient) return { kind: "error", message: tx("Phiếu vừa thay đổi, tải lại trang để xem bản mới") };
      const editor = await lastEditor(db, o.orderId);
      return {
        kind: "conflict",
        latest: {
          version: o.version,
          patientDishId: o.patient.dishId,
          tags: o.patient.tags,
          choices: o.patient.choices,
          note: o.patient.note ?? "",
          guests: Object.fromEntries(o.guests.map((g) => [g.dishId, g.quantity])),
        },
        who: editor?.who ? tr(locale, editor.who) : tx("Người khác"),
        pvp: editor?.who === "Phục vụ phòng",
        at: editor ? vnTime(editor.at) : "",
      };
    }
    if (e.code === "CUTOFF_PASSED") {
      return { kind: "error", message: tx("Bữa này vừa qua giờ chốt. Cần đổi thì báo điều dưỡng khoa") };
    }
    return { kind: "error", message: tr(locale, e.message) };
  }
  refresh();
  return { kind: "saved", href: `${patientPath(t)}/order/confirmation?date=${input.date}&meal=${input.meal}` };
}

/** BN02: "Đặt giống hôm nay" cho các bữa chưa đặt của một ngày. */
export async function copyTodayAction(qrToken: string, _: ActionState, formData: FormData): Promise<ActionState> {
  const t = token.parse(qrToken);
  const p = await requirePatient(t);
  const tx = await getExtracted();
  const mt = await getMealText();
  const locale = await getLocale();
  return runAction(async () => {
    const date = iso.parse(formData.get("date"));
    // Nút trong thẻ bữa gửi kèm bữa đó; không gửi thì chép mọi bữa còn trống.
    const meal = z.enum(["SANG", "TRUA", "TOI"]).optional().parse(formData.get("meal") ?? undefined);
    const { copied, skipped } = await copyFromToday(db, { admissionId: p.admissionId, dietCode: p.dietCode, date, meals: meal ? [meal] : undefined });
    if (!copied.length) throw new OrderError("DISH_NOT_ON_MENU", tx("Không có bữa nào đặt giống được, chọn món từng bữa nhé"));
    const and = locale === "en" ? " and " : " và ";
    const names = copied.map((m) => mt.name(m).toLowerCase()).join(and);
    const done = tx("Đã đặt bữa {meals} giống hôm nay", { meals: names });
    const miss = skipped.length ? tx("Bữa {meals} không có món đó, chọn riêng nhé", { meals: skipped.map((m) => mt.name(m).toLowerCase()).join(", ") }) : "";
    return miss ? `${done}. ${miss}` : done;
  });
}

/** BN06: tự hủy một hoặc nhiều bữa chưa chốt. */
export async function cancelMealsAction(qrToken: string, _: ActionState, formData: FormData): Promise<ActionState> {
  const t = token.parse(qrToken);
  const p = await requirePatient(t);
  const tx = await getExtracted();
  return runAction(async () => {
    const orderIds = formData.getAll("orderId").map((v) => id.parse(v));
    const { cancelled, kept } = await patientCancel(db, { admissionId: p.admissionId, orderIds });
    const done = tx("Đã hủy {n, plural, other {# bữa}}, bếp đã nhận", { n: cancelled.length });
    return kept.length ? `${done}. ${tx("{n, plural, other {# bữa}} vừa qua giờ chốt nên vẫn giữ", { n: kept.length })}` : done;
  });
}

export async function undoCancelAction(qrToken: string, _: ActionState, formData: FormData): Promise<ActionState> {
  const t = token.parse(qrToken);
  const p = await requirePatient(t);
  const tx = await getExtracted();
  return runAction(async () => {
    await patientUndoCancel(db, { admissionId: p.admissionId, orderId: id.parse(formData.get("orderId")) });
    return tx("Đã đặt lại bữa này");
  });
}

/** Người bệnh hoặc người nhà đánh giá một bữa đã phát. Gửi lại thì sửa đánh giá cũ. */
export async function rateMealAction(qrToken: string, _: ActionState, formData: FormData): Promise<ActionState> {
  const t = token.parse(qrToken);
  const p = await requirePatient(t);
  const tx = await getExtracted();
  return runAction(async () => {
    await rateMeal(db, {
      admissionId: p.admissionId,
      orderId: id.parse(formData.get("orderId")),
      stars: Number(formData.get("stars") ?? 0),
      tags: formData.getAll("tag").map(String),
      comment: String(formData.get("comment") ?? ""),
    });
    return { message: tx("Cảm ơn bạn, bếp đã nhận đánh giá"), href: `${patientPath(t)}/ratings?done=1` };
  });
}

// ---------- Báo lỗi, góp ý về app (người nhà) ----------

async function patientWho(qrToken: string) {
  const t = token.parse(qrToken);
  const p = await requirePatient(t);
  return { t, who: { kind: "patient" as const, admissionId: p.admissionId, roomCode: p.roomCode } };
}

export async function patientBugAction(qrToken: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { t, who } = await patientWho(qrToken);
  const tx = await getExtracted();
  return runAction(async () => {
    await reportBug(db, who, { choice: String(f.get("choice") ?? ""), comment: String(f.get("comment") ?? ""), page: String(f.get("page") ?? ""), device: String(f.get("device") ?? "") });
    return { message: tx("Đã gửi. Cảm ơn bạn, chúng tôi sẽ xem sớm"), href: patientPath(t) };
  });
}

export async function patientSurveyAction(qrToken: string, _: ActionState, f: FormData): Promise<ActionState> {
  const { t, who } = await patientWho(qrToken);
  const tx = await getExtracted();
  return runAction(async () => {
    await submitSurvey(db, who, {
      stars: Number(f.get("stars") ?? 0),
      choice: String(f.get("choice") ?? ""),
      comment: String(f.get("comment") ?? ""),
      page: String(f.get("page") ?? ""),
      device: String(f.get("device") ?? ""),
    });
    return { message: tx("Cảm ơn bạn đã góp ý"), href: patientPath(t) };
  });
}

export async function patientSnoozeAction(qrToken: string): Promise<ActionState> {
  const { who } = await patientWho(qrToken);
  const tx = await getExtracted();
  return runAction(async () => {
    await snoozeSurvey(db, who);
    return tx("Sẽ hỏi lại vào ngày mai");
  });
}
