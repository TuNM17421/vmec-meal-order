"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { runAction, type ActionState } from "@/server/action-result";
import { requireStaff } from "@/server/session";
import {
  admitPatient,
  correctPatient,
  grantPatientEdit,
  searchPatients,
  type PatientHit,
  resetVerifyCode,
  setPlannedDischarge,
  setRestrictions,
  transferRoom,
  unlockVerifyCode,
} from "@/server/admissions";
import { cancelUpcomingOrders, changeDiet, dischargeAdmission, saveOrder } from "@/server/orders";
import { formatServiceDate, labelDay, vnInstant, vnTime, vnToday } from "@/server/time";
import { OrderError } from "@/server/errors";
import { suggestTags } from "@/server/ai-tags";
import { aiEnabled } from "@/server/ai";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

const id = z.coerce.number().int().positive();

/** Đường dẫn màn điều dưỡng của một phòng. */
async function roomHref(roomId: number, man?: string) {
  const room = await db.room.findUniqueOrThrow({ where: { id: roomId } });
  return `/nurse?departmentId=${room.departmentId}&room=${room.id}${man ? `&screen=${man}` : ""}`;
}

async function admissionRoom(admissionId: number) {
  const admission = await db.admission.findUnique({ where: { id: admissionId }, include: { room: true } });
  if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
  return admission;
}

/** DD03: nhận bệnh nhân vào phòng trống, xong chuyển sang màn mã đặt món. */
export async function admitAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const input = z
      .object({
        roomId: id,
        label: z.string().max(40),
        pid: z.string({ message: t("Chưa nhập PID") }).max(9),
        fullName: z.string({ message: t("Chưa nhập họ tên") }).max(120),
        gender: z.string({ message: t("Chưa chọn giới tính") }),
        birthDate: z.string({ message: t("Chưa nhập ngày sinh") }).max(10),
        dietCode: z.string({ message: t("Chưa chọn chế độ ăn") }).min(1, t("Chưa chọn chế độ ăn")),
      })
      .parse(Object.fromEntries(formData));
    const { verifyCode } = await admitPatient(db, { by: { channel: "NURSE", userId: staff.id }, ...input, restrictions: formData.getAll("restrictions").map(String) });
    const room = await db.room.findUniqueOrThrow({ where: { id: input.roomId } });
    return {
      message: t("Phòng {code}: đã nhận {name}. Mã đặt món {pin}", { code: room.code, name: input.label.trim().replace(/\s+/g, " "), pin: verifyCode }),
      href: await roomHref(room.id, "code"),
    };
  });
}

/**
 * Đủ 9 số PID: tìm lượt nằm viện cũ cùng PID trong hệ thống (nếu có) để điền sẵn họ tên, giới tính, ngày sinh,
 * dùng lại nhãn và báo PID đang nằm phòng khác. Chưa có HIS nên PID mới thì điều dưỡng nhập tay.
 */
export async function lookupPatientAction(pid: string): Promise<PatientHit | null> {
  await requireStaff("nurse");
  const p = String(pid).replace(/\D/g, "").slice(0, 9);
  if (p.length !== 9) return null;
  return (await searchPatients(db, p)).find((h) => h.pid === p) ?? null;
}

/** Ô tìm bệnh nhân: tìm theo PID hoặc nhãn trong các lượt nằm viện trước. */
export async function searchPatientsAction(query: string): Promise<PatientHit[]> {
  await requireStaff("nurse");
  return searchPatients(db, String(query).slice(0, 40));
}

/** Gợi ý nhãn kiêng khem từ ghi chú. Chỉ gửi nội dung ghi chú sang OpenAI, không kèm nhãn bệnh nhân, PID hay phòng. */
export async function suggestTagsAction(
  note: string,
): Promise<{ ok: true; codes: string[]; unsure: boolean; reason: string } | { ok: false; message: string }> {
  await requireStaff("nurse");
  if (!(await aiEnabled(db))) return { ok: false, message: "Gợi ý bằng AI đang tắt." };
  const tags = await db.restrictionTag.findMany({ where: { active: true }, select: { code: true, label: true }, orderBy: { label: "asc" } });
  const r = await suggestTags(db, String(note), tags);
  if (!r) return { ok: false, message: "AI chưa gợi ý được lúc này, chọn nhãn bằng tay." };
  return { ok: true, ...r };
}

/** DD04: đổi chế độ ăn và kiêng khem cùng lúc. Phiếu chưa chốt được đánh dấu để chọn lại. */
export async function updateDietAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const input = z
      .object({ admissionId: id, dietCode: z.string({ message: t("Chưa chọn chế độ ăn") }).min(1) })
      .parse(Object.fromEntries(formData));
    const admission = await admissionRoom(input.admissionId);
    const diet = await db.dietCode.findUnique({ where: { code: input.dietCode } });
    if (!diet) throw new OrderError("DIET_NOT_FOUND", "Không có chế độ ăn này");
    const { restrictions } = await setRestrictions(db, { by: { channel: "NURSE", userId: staff.id },
      admissionId: input.admissionId,
      restrictions: formData.getAll("restrictions").map(String),
    });
    const { flagged } = await changeDiet(db, { ...input, actor: { channel: "NURSE", userId: staff.id } });
    const name = diet.name;
    const head =
      flagged === null
        ? t("Phòng {code}: giữ chế độ {diet}, lưu {n, plural, other {# kiêng khem}}", { code: admission.room.code, diet: name, n: restrictions.length })
        : t("Phòng {code}: đã đổi sang {diet}", { code: admission.room.code, diet: name });
    const tail = flagged?.length ? `. ${t("{n, plural, other {# phiếu}} chưa chốt cần chọn lại món", { n: flagged.length })}` : "";
    return { message: head + tail, href: await roomHref(admission.roomId) };
  });
}

const TIME = /^\d{2}:\d{2}$/;

/**
 * DD02: người bệnh báo sẽ ra viện và nhờ hủy bữa. Ghi giờ ra viện dự kiến và hủy các bữa đã chọn.
 * Không tự hủy bữa nào người bệnh không nhắc. Phòng vẫn mở tới khi xác nhận đã ra viện.
 */
export async function dischargeCancelAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const admissionId = id.parse(formData.get("admissionId"));
    const admission = await admissionRoom(admissionId);
    const custom = String(formData.get("customTime") ?? "");
    const chip = String(formData.get("time") ?? "");
    const time = TIME.test(custom) ? custom : TIME.test(chip) ? chip : null;
    if (!time) throw new OrderError("CANCEL_REASON_REQUIRED", t("Chưa chọn giờ ra viện"));
    const at = vnInstant(vnToday(), time);
    await setPlannedDischarge(db, { by: { channel: "NURSE", userId: staff.id }, admissionId, at });
    const orderIds = formData.getAll("orderIds").map((v) => id.parse(v));
    let cancelled = 0;
    let kept = 0;
    if (orderIds.length) {
      const r = await cancelUpcomingOrders(db, {
        admissionId,
        orderIds,
        reason: `Người bệnh nhờ hủy khi ra viện ${time}`,
        actor: { channel: "NURSE", userId: staff.id },
      });
      cancelled = r.cancelled.length;
      kept = r.kept.length;
    }
    const keptText = kept ? `, ${t("{n, plural, other {# phiếu}} vừa qua giờ chốt nên giữ", { n: kept })}` : "";
    return {
      message: t("Phòng {code}: ghi ra viện {time}, hủy {n, plural, other {# phiếu}}", { code: admission.room.code, time, n: cancelled }) + keptText,
      href: await roomHref(admission.roomId),
    };
  });
}

/** Xác nhận người bệnh đã rời phòng: đóng lượt nằm viện để phòng nhận người mới. Không hủy thêm phiếu nào. */
export async function confirmDischargeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const admissionId = id.parse(formData.get("admissionId"));
    const admission = await admissionRoom(admissionId);
    const at = admission.plannedDischargeAt && admission.plannedDischargeAt < new Date() ? admission.plannedDischargeAt : new Date();
    const { openOrders } = await dischargeAdmission(db, { admissionId, at, actor: { channel: "NURSE", userId: staff.id } });
    const still = openOrders.length ? `. ${t("Còn {n, plural, other {# phiếu}} vẫn tính phí nếu người bệnh không nhắc hủy", { n: openOrders.length })}` : "";
    return { message: t("Phòng {code}: {name} đã ra viện {at}", { code: admission.room.code, name: admission.label, at: vnTime(at) }) + still, href: await roomHref(admission.roomId) };
  });
}

/** DD08: hủy muộn sau khi đã ra viện (người bệnh gọi báo), chỉ các bữa chưa chốt. */
export async function cancelUpcomingAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const input = z.object({ admissionId: id, reason: z.string().max(200) }).parse(Object.fromEntries(formData));
    const admission = await admissionRoom(input.admissionId);
    const orderIds = formData.getAll("orderIds").map((v) => id.parse(v));
    if (!orderIds.length) throw new OrderError("CANCEL_REASON_REQUIRED", t("Chưa chọn bữa nào để hủy"));
    const { cancelled, kept } = await cancelUpcomingOrders(db, {
      ...input,
      orderIds,
      actor: { channel: "NURSE", userId: staff.id },
    });
    const keptText = kept.length ? `, ${t("{n, plural, other {# phiếu}} đã qua giờ chốt nên giữ", { n: kept.length })}` : "";
    return { message: t("Phòng {code}: đã hủy {n, plural, other {# phiếu}}", { code: admission.room.code, n: cancelled.length }) + keptText, href: await roomHref(admission.roomId) };
  });
}

/** Sửa thông tin nhập sai, mỗi lượt nằm viện một lần. Đổi mã đặt món thì mở luôn màn mã để báo người nhà. */
export async function correctPatientAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const input = z
      .object({
        admissionId: id,
        pid: z.string({ message: t("Chưa nhập PID") }).max(9),
        fullName: z.string({ message: t("Chưa nhập họ tên") }).max(120),
        gender: z.string({ message: t("Chưa chọn giới tính") }),
        birthDate: z.string({ message: t("Chưa nhập ngày sinh") }).max(10),
        reason: z.string({ message: t("Chưa chọn lý do sửa") }),
      })
      .parse(Object.fromEntries(formData));
    const { newCode } = await correctPatient(db, { ...input, by: { channel: "NURSE", userId: staff.id } });
    const { roomId } = await admissionRoom(input.admissionId);
    return {
      message: newCode ? t("Đã sửa thông tin. Mã đặt món mới {pin}, báo lại người nhà", { pin: newCode }) : t("Đã sửa thông tin người bệnh"),
      href: await roomHref(roomId, newCode ? "code" : undefined),
    };
  });
}

/** Chỉ quản trị: mở thêm một lượt sửa khi đã dùng hết. */
export async function grantEditAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const input = z.object({ admissionId: id, reason: z.string({ message: t("Chưa chọn lý do sửa") }) }).parse(Object.fromEntries(formData));
    await grantPatientEdit(db, { ...input, by: { channel: "SYSTEM", userId: staff.id } });
    return t("Đã mở thêm một lượt sửa thông tin");
  });
}

export async function resetCodeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const { verifyCode } = await resetVerifyCode(db, { by: { channel: "NURSE", userId: staff.id }, admissionId: id.parse(formData.get("admissionId")) });
    return t("Đã cấp mã mới {pin}. Mã cũ hết hiệu lực", { pin: verifyCode });
  });
}

export async function unlockCodeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    await unlockVerifyCode(db, { by: { channel: "NURSE", userId: staff.id }, admissionId: id.parse(formData.get("admissionId")) });
    return t("Đã mở khóa, người nhà nhập lại mã cũ được");
  });
}

/** DD07: chuyển sang phòng trống; phiếu từ hôm nay đi theo người bệnh. */
export async function transferAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const input = z
      .object({ admissionId: id, toRoomId: id.or(z.literal("").transform(() => 0)) })
      .parse(Object.fromEntries(formData));
    if (!input.toRoomId) throw new OrderError("ROOM_NOT_FOUND", t("Chưa chọn phòng mới"));
    const r = await transferRoom(db, { ...input, by: { channel: "NURSE", userId: staff.id } });
    return {
      message: t("Đã chuyển {from} sang {to}. {n, plural, other {# phiếu}} đi theo người bệnh", { from: r.fromCode, to: r.toCode, n: r.movedOrders }),
      href: await roomHref(input.toRoomId),
    };
  });
}

/**
 * DD05: điều dưỡng đổi món suất bệnh nhân của một phiếu. Sau giờ chốt vẫn sửa được nhưng bắt buộc chọn lý do
 * (saveOrder ghi UPDATE_AFTER_CUTOFF vào lịch sử, bếp thấy trong mục Đã đổi sau khi in). Suất khách giữ nguyên.
 */
export async function editOrderAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const input = z
      .object({
        orderId: id,
        version: id,
        dishId: z.coerce.number({ message: t("Chưa chọn món") }).int().positive(t("Chưa chọn món")),
        reason: z.string().trim().max(60).optional(),
        note: z.string().trim().max(140).optional(),
      })
      .parse(Object.fromEntries(formData));
    const order = await db.mealOrder.findUnique({ where: { id: input.orderId }, include: { lines: true } });
    if (!order || order.status !== "OPEN") throw new OrderError("ADMISSION_NOT_FOUND", t("Không tìm thấy phiếu"));
    const patient = order.lines.find((l) => l.kind === "PATIENT");
    const reason = [input.reason, input.note].filter(Boolean).join(": ");
    const save = (override?: { reason: string }) =>
      saveOrder(db, {
        admissionId: order.admissionId,
        serviceDate: formatServiceDate(order.serviceDate),
        meal: order.meal,
        expectedVersion: input.version,
        // Giữ lựa chọn trong suất cơm nếu vẫn là suất cơm (saveOrder tự bỏ khi đổi sang món khác).
        patient: { dishId: input.dishId, tags: patient?.tags ?? [], choices: patient?.choices ?? [], note: patient?.note ?? undefined },
        guests: order.lines
          .filter((l) => l.kind === "GUEST")
          .map((l) => ({ dishId: l.dishId, quantity: l.quantity, tags: l.tags, note: l.note ?? undefined })),
        confirmLargeGuestCount: true,
        override,
        actor: { channel: "NURSE", userId: staff.id },
      });
    try {
      await save();
    } catch (e) {
      if (!(e instanceof OrderError) || e.code !== "CUTOFF_PASSED") throw e;
      if (reason.length < 3) {
        throw new OrderError("CUTOFF_PASSED", t("Bữa này đã qua giờ chốt: chọn lý do để bếp biết vì sao đổi"));
      }
      await save({ reason });
    }
    const mt = await getMealText();
    const locale = await getLocale();
    return {
      message: t("Đã gửi bếp: {meal} {day}", { meal: mt.title(order.meal).toLowerCase(), day: labelDay(formatServiceDate(order.serviceDate), locale) }),
      href: await roomHref(order.roomId),
    };
  });
}

/** Điều dưỡng đặt giúp một bữa chưa đặt (trước giờ chốt). Kiêng khem của người bệnh đi kèm suất. */
export async function placeOrderAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  const t = await getExtracted();
  return runAction(async () => {
    const input = z
      .object({
        admissionId: id,
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        meal: z.enum(["SANG", "TRUA", "TOI"]),
        dishId: z.coerce.number({ message: t("Chưa chọn món") }).int().positive(t("Chưa chọn món")),
      })
      .parse(Object.fromEntries(formData));
    const admission = await admissionRoom(input.admissionId);
    if (admission.dischargedAt) throw new OrderError("ADMISSION_NOT_FOUND", t("Người bệnh đã ra viện"));
    await saveOrder(db, {
      admissionId: input.admissionId,
      serviceDate: input.date,
      meal: input.meal,
      expectedVersion: null,
      patient: { dishId: input.dishId, tags: admission.restrictions },
      actor: { channel: "NURSE", userId: staff.id },
    });
    const mt = await getMealText();
    const locale = await getLocale();
    return {
      message: t("Phòng {code}: đã đặt giúp {meal} {day}", { code: admission.room.code, meal: mt.title(input.meal).toLowerCase(), day: labelDay(input.date, locale) }),
      href: await roomHref(admission.roomId),
    };
  });
}
