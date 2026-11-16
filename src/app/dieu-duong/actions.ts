"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { runAction, type ActionState } from "@/server/action-result";
import { requireStaff } from "@/server/session";
import {
  admitPatient,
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
import { aiTagsEnabled, suggestTags } from "@/server/ai-tags";

const id = z.coerce.number().int().positive();
const MEAL_LABEL = { SANG: "Sáng", TRUA: "Trưa", TOI: "Tối" } as const;

/** Đường dẫn màn điều dưỡng của một phòng. */
async function roomHref(roomId: number, man?: string) {
  const room = await db.room.findUniqueOrThrow({ where: { id: roomId } });
  return `/dieu-duong?khoa=${room.departmentId}&phong=${room.id}${man ? `&man=${man}` : ""}`;
}

async function admissionRoom(admissionId: number) {
  const admission = await db.admission.findUnique({ where: { id: admissionId }, include: { room: true } });
  if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
  return admission;
}

/** DD03: nhận bệnh nhân vào phòng trống, xong chuyển sang màn mã đặt món. */
export async function admitAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    const input = z
      .object({
        roomId: id,
        label: z.string().max(40),
        pid: z.string({ message: "Chưa nhập PID" }).max(20),
        gender: z.string({ message: "Chưa chọn giới tính" }),
        birthDate: z.string({ message: "Chưa nhập ngày sinh" }).max(10),
        dietCode: z.string({ message: "Chưa chọn chế độ ăn" }).min(1, "Chưa chọn chế độ ăn"),
      })
      .parse(Object.fromEntries(formData));
    const { verifyCode } = await admitPatient(db, { ...input, restrictions: formData.getAll("restrictions").map(String) });
    const room = await db.room.findUniqueOrThrow({ where: { id: input.roomId } });
    return {
      message: `Phòng ${room.code}: đã nhận ${input.label.trim().replace(/\s+/g, " ")}. Mã đặt món ${verifyCode}`,
      href: await roomHref(room.id, "ma"),
    };
  });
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
  if (!aiTagsEnabled()) return { ok: false, message: "Gợi ý bằng AI đang tắt." };
  const tags = await db.restrictionTag.findMany({ where: { active: true }, select: { code: true, label: true }, orderBy: { label: "asc" } });
  try {
    const r = await suggestTags(String(note), tags);
    if (!r) return { ok: false, message: "AI không đưa ra được gợi ý, chọn nhãn bằng tay." };
    return { ok: true, ...r };
  } catch (e) {
    console.error("suggestTags", e instanceof Error ? e.message : e);
    return { ok: false, message: "Không gọi được AI lúc này, chọn nhãn bằng tay." };
  }
}

/** DD04: đổi chế độ ăn và kiêng khem cùng lúc. Phiếu chưa chốt được đánh dấu để chọn lại. */
export async function updateDietAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  return runAction(async () => {
    const input = z
      .object({ admissionId: id, dietCode: z.string({ message: "Chưa chọn chế độ ăn" }).min(1) })
      .parse(Object.fromEntries(formData));
    const admission = await admissionRoom(input.admissionId);
    const diet = await db.dietCode.findUnique({ where: { code: input.dietCode } });
    if (!diet) throw new OrderError("DIET_NOT_FOUND", "Không có chế độ ăn này");
    const { restrictions } = await setRestrictions(db, {
      admissionId: input.admissionId,
      restrictions: formData.getAll("restrictions").map(String),
    });
    const { flagged } = await changeDiet(db, { ...input, actor: { channel: "NURSE", userId: staff.id } });
    const name = diet.name;
    const head =
      flagged === null
        ? `Phòng ${admission.room.code}: giữ chế độ ${name}, lưu ${restrictions.length} kiêng khem`
        : `Phòng ${admission.room.code}: đã đổi sang ${name}`;
    const tail = flagged?.length ? `. ${flagged.length} phiếu chưa chốt cần chọn lại món` : "";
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
  return runAction(async () => {
    const admissionId = id.parse(formData.get("admissionId"));
    const admission = await admissionRoom(admissionId);
    const custom = String(formData.get("customTime") ?? "");
    const chip = String(formData.get("time") ?? "");
    const time = TIME.test(custom) ? custom : TIME.test(chip) ? chip : null;
    if (!time) throw new OrderError("CANCEL_REASON_REQUIRED", "Chưa chọn giờ ra viện");
    const at = vnInstant(vnToday(), time);
    await setPlannedDischarge(db, { admissionId, at });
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
    const keptText = kept ? `, ${kept} phiếu vừa qua giờ chốt nên giữ` : "";
    return {
      message: `Phòng ${admission.room.code}: ghi ra viện ${time}, hủy ${cancelled} phiếu${keptText}`,
      href: await roomHref(admission.roomId),
    };
  });
}

/** Xác nhận người bệnh đã rời phòng: đóng lượt nằm viện để phòng nhận người mới. Không hủy thêm phiếu nào. */
export async function confirmDischargeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  return runAction(async () => {
    const admissionId = id.parse(formData.get("admissionId"));
    const admission = await admissionRoom(admissionId);
    const at = admission.plannedDischargeAt && admission.plannedDischargeAt < new Date() ? admission.plannedDischargeAt : new Date();
    const { openOrders } = await dischargeAdmission(db, { admissionId, at, actor: { channel: "NURSE", userId: staff.id } });
    const still = openOrders.length ? `. Còn ${openOrders.length} phiếu vẫn tính phí nếu người bệnh không nhắc hủy` : "";
    return { message: `Phòng ${admission.room.code}: ${admission.label} đã ra viện ${vnTime(at)}${still}`, href: await roomHref(admission.roomId) };
  });
}

/** DD08: hủy muộn sau khi đã ra viện (người bệnh gọi báo), chỉ các bữa chưa chốt. */
export async function cancelUpcomingAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  return runAction(async () => {
    const input = z.object({ admissionId: id, reason: z.string().max(200) }).parse(Object.fromEntries(formData));
    const admission = await admissionRoom(input.admissionId);
    const orderIds = formData.getAll("orderIds").map((v) => id.parse(v));
    if (!orderIds.length) throw new OrderError("CANCEL_REASON_REQUIRED", "Chưa chọn bữa nào để hủy");
    const { cancelled, kept } = await cancelUpcomingOrders(db, {
      ...input,
      orderIds,
      actor: { channel: "NURSE", userId: staff.id },
    });
    const keptText = kept.length ? `, ${kept.length} phiếu đã qua giờ chốt nên giữ` : "";
    return { message: `Phòng ${admission.room.code}: đã hủy ${cancelled.length} phiếu${keptText}`, href: await roomHref(admission.roomId) };
  });
}

export async function resetCodeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    const { verifyCode } = await resetVerifyCode(db, { admissionId: id.parse(formData.get("admissionId")) });
    return `Đã cấp mã mới ${verifyCode}. Mã cũ hết hiệu lực`;
  });
}

export async function unlockCodeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    await unlockVerifyCode(db, { admissionId: id.parse(formData.get("admissionId")) });
    return "Đã mở khóa, người nhà nhập lại mã cũ được";
  });
}

/** DD07: chuyển sang phòng trống; phiếu từ hôm nay đi theo người bệnh. */
export async function transferAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    const input = z
      .object({ admissionId: id, toRoomId: id.or(z.literal("").transform(() => 0)) })
      .parse(Object.fromEntries(formData));
    if (!input.toRoomId) throw new OrderError("ROOM_NOT_FOUND", "Chưa chọn phòng mới");
    const r = await transferRoom(db, input);
    return {
      message: `Đã chuyển ${r.fromCode} sang ${r.toCode}. ${r.movedOrders} phiếu đi theo người bệnh`,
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
  return runAction(async () => {
    const input = z
      .object({
        orderId: id,
        version: id,
        dishId: z.coerce.number({ message: "Chưa chọn món" }).int().positive("Chưa chọn món"),
        reason: z.string().trim().max(60).optional(),
        note: z.string().trim().max(140).optional(),
      })
      .parse(Object.fromEntries(formData));
    const order = await db.mealOrder.findUnique({ where: { id: input.orderId }, include: { lines: true } });
    if (!order || order.status !== "OPEN") throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy phiếu");
    const patient = order.lines.find((l) => l.kind === "PATIENT");
    const reason = [input.reason, input.note].filter(Boolean).join(": ");
    const save = (override?: { reason: string }) =>
      saveOrder(db, {
        admissionId: order.admissionId,
        serviceDate: formatServiceDate(order.serviceDate),
        meal: order.meal,
        expectedVersion: input.version,
        // Giữ lựa chọn trong mâm nếu vẫn là mâm (saveOrder tự bỏ khi đổi sang món khác).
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
        throw new OrderError("CUTOFF_PASSED", "Bữa này đã qua giờ chốt: chọn lý do để bếp biết vì sao đổi");
      }
      await save({ reason });
    }
    return {
      message: `Đã gửi bếp: bữa ${MEAL_LABEL[order.meal].toLowerCase()} ${labelDay(formatServiceDate(order.serviceDate))}`,
      href: await roomHref(order.roomId),
    };
  });
}

/** Điều dưỡng đặt giúp một bữa chưa đặt (trước giờ chốt). Kiêng khem của người bệnh đi kèm suất. */
export async function placeOrderAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  return runAction(async () => {
    const input = z
      .object({
        admissionId: id,
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        meal: z.enum(["SANG", "TRUA", "TOI"]),
        dishId: z.coerce.number({ message: "Chưa chọn món" }).int().positive("Chưa chọn món"),
      })
      .parse(Object.fromEntries(formData));
    const admission = await admissionRoom(input.admissionId);
    if (admission.dischargedAt) throw new OrderError("ADMISSION_NOT_FOUND", "Người bệnh đã ra viện");
    await saveOrder(db, {
      admissionId: input.admissionId,
      serviceDate: input.date,
      meal: input.meal,
      expectedVersion: null,
      patient: { dishId: input.dishId, tags: admission.restrictions },
      actor: { channel: "NURSE", userId: staff.id },
    });
    return {
      message: `Phòng ${admission.room.code}: đã đặt giúp bữa ${MEAL_LABEL[input.meal].toLowerCase()} ${labelDay(input.date)}`,
      href: await roomHref(admission.roomId),
    };
  });
}
