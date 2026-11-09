"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { runAction, type ActionState } from "@/server/action-result";
import { requireStaff } from "@/server/session";
import { admitPatient, resetVerifyCode } from "@/server/admissions";
import { cancelUpcomingOrders, changeDiet, dischargeAdmission } from "@/server/orders";
import { OrderError } from "@/server/errors";

const id = z.coerce.number().int().positive();

export async function admitAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    const input = z
      .object({ roomId: id, label: z.string().max(40), dietCode: z.string().min(1, "Chưa chọn chế độ ăn") })
      .parse(Object.fromEntries(formData));
    const { verifyCode } = await admitPatient(db, input);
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
      ? ` Còn ${openOrders.length} phiếu từ hôm nay vẫn được nấu và tính tiền. Nếu người bệnh muốn hủy, bấm "Hủy phiếu chưa chốt" ở phòng ${admission.room.code}.`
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
    const { cancelled, kept } = await cancelUpcomingOrders(db, {
      ...input,
      actor: { channel: "NURSE", userId: staff.id },
    });
    const keptText = kept.length ? ` ${kept.length} phiếu đã qua giờ chốt nên giữ nguyên và vẫn tính tiền.` : "";
    return `Phòng ${admission.room.code}, ${admission.label}: đã hủy ${cancelled.length} phiếu chưa chốt.${keptText}`;
  });
}

export async function resetCodeAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("nurse");
  return runAction(async () => {
    const { verifyCode } = await resetVerifyCode(db, { admissionId: id.parse(formData.get("admissionId")) });
    return `Mã mới: ${verifyCode}`;
  });
}
