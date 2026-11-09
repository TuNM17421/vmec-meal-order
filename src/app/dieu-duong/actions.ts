"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { runAction, type ActionState } from "@/server/action-result";
import { requireStaff } from "@/server/session";
import { admitPatient, resetVerifyCode, setRestrictions, transferRoom } from "@/server/admissions";
import { cancelUpcomingOrders, changeDiet, dischargeAdmission, saveOrder } from "@/server/orders";
import { formatServiceDate, labelDay } from "@/server/time";
import { OrderError } from "@/server/errors";

const id = z.coerce.number().int().positive();

export async function admitAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    const input = z
      .object({ roomId: id, label: z.string().max(40), dietCode: z.string().min(1, "Chưa chọn chế độ ăn") })
      .parse(Object.fromEntries(formData));
    const { verifyCode } = await admitPatient(db, { ...input, restrictions: formData.getAll("restrictions").map(String) });
    const room = await db.room.findUniqueOrThrow({ where: { id: input.roomId } });
    return `Phòng ${room.code}: đã nhận ${input.label.trim().replace(/\s+/g, " ")}. Mã đặt món cho người nhà: ${verifyCode}`;
  });
}

export async function changeDietAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  return runAction(async () => {
    const input = z.object({ admissionId: id, dietCode: z.string().min(1) }).parse(Object.fromEntries(formData));
    const diet = await db.dietCode.findUnique({ where: { code: input.dietCode } });
    if (!diet) throw new OrderError("DIET_NOT_FOUND", "Không có chế độ ăn này");
    const { flagged } = await changeDiet(db, { ...input, actor: { channel: "NURSE", userId: staff.id } });
    if (flagged === null) return `Bệnh nhân đang ở chế độ ${diet.name}, không có gì thay đổi`;
    return flagged.length
      ? `Đã đổi sang ${diet.name}. ${flagged.length} phiếu chưa chốt được đánh dấu để bếp và PVP xem lại.`
      : `Đã đổi sang ${diet.name}`;
  });
}

export async function dischargeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  return runAction(async () => {
    const admissionId = id.parse(formData.get("admissionId"));
    const admission = await db.admission.findUnique({ where: { id: admissionId }, include: { room: true } });
    if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
    const { openOrders } = await dischargeAdmission(db, {
      admissionId,
      actor: { channel: "NURSE", userId: staff.id },
    });
    const still = openOrders.length
      ? ` Còn ${openOrders.length} phiếu từ hôm nay vẫn được nấu và tính tiền. Nếu người bệnh muốn hủy, dùng "Hủy giúp người bệnh" ở phòng ${admission.room.code}.`
      : "";
    return `Phòng ${admission.room.code}: đã cho ${admission.label} ra viện.${still}`;
  });
}

export async function cancelUpcomingAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  return runAction(async () => {
    const input = z
      .object({ admissionId: id, reason: z.string().max(200) })
      .parse(Object.fromEntries(formData));
    const admission = await db.admission.findUnique({ where: { id: input.admissionId }, include: { room: true } });
    if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
    const orderIds = formData.getAll("orderIds").map((v) => id.parse(v));
    if (!orderIds.length) throw new OrderError("CANCEL_REASON_REQUIRED", "Chưa chọn bữa nào để hủy");
    const { cancelled, kept } = await cancelUpcomingOrders(db, {
      ...input,
      orderIds,
      actor: { channel: "NURSE", userId: staff.id },
    });
    const keptText = kept.length ? ` ${kept.length} phiếu đã qua giờ chốt nên giữ nguyên và vẫn tính tiền.` : "";
    return `Phòng ${admission.room.code}, ${admission.label}: đã hủy ${cancelled.length} phiếu.${keptText}`;
  });
}

export async function resetCodeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    const { verifyCode } = await resetVerifyCode(db, { admissionId: id.parse(formData.get("admissionId")) });
    return `Mã mới: ${verifyCode}`;
  });
}

export async function setRestrictionsAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    const admissionId = id.parse(formData.get("admissionId"));
    const { restrictions } = await setRestrictions(db, {
      admissionId,
      restrictions: formData.getAll("restrictions").map(String),
    });
    return restrictions.length ? `Đã lưu ${restrictions.length} kiêng khem` : "Đã bỏ hết kiêng khem";
  });
}

export async function transferAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    const input = z.object({ admissionId: id, toRoomId: id }).parse(Object.fromEntries(formData));
    const r = await transferRoom(db, input);
    return `Đã chuyển từ phòng ${r.fromCode} sang ${r.toCode}. ${r.movedOrders} phiếu từ hôm nay đi theo người bệnh.`;
  });
}

/**
 * Điều dưỡng đổi món suất bệnh nhân của một phiếu. Sau giờ chốt vẫn sửa được nhưng bắt buộc ghi lý do
 * (saveOrder ghi UPDATE_AFTER_CUTOFF vào lịch sử). Suất khách giữ nguyên.
 */
export async function editOrderAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("nurse");
  return runAction(async () => {
    const input = z
      .object({ orderId: id, version: id, dishId: id, reason: z.string().trim().max(200).optional() })
      .parse(Object.fromEntries(formData));
    const order = await db.mealOrder.findUnique({ where: { id: input.orderId }, include: { lines: true } });
    if (!order || order.status !== "OPEN") throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy phiếu");
    const patient = order.lines.find((l) => l.kind === "PATIENT");
    const save = (override?: { reason: string }) =>
      saveOrder(db, {
        admissionId: order.admissionId,
        serviceDate: formatServiceDate(order.serviceDate),
        meal: order.meal,
        expectedVersion: input.version,
        patient: { dishId: input.dishId, tags: patient?.tags ?? [], note: patient?.note ?? undefined },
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
      if (!input.reason || input.reason.length < 3) {
        throw new OrderError("CUTOFF_PASSED", "Bữa này đã qua giờ chốt: ghi lý do để sửa (bếp sẽ thấy trong lịch sử phiếu)");
      }
      await save({ reason: input.reason });
    }
    return `Đã sửa phiếu ${labelDay(formatServiceDate(order.serviceDate))}`;
  });
}
