"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { runAction, type ActionState } from "@/server/action-result";
import { requireStaff } from "@/server/session";
import {
  addMenuItem,
  copyWeek,
  createDish,
  importMenu,
  parseMenuWorkbook,
  removeMenuItem,
  updateDish,
} from "@/server/menu";
import { OrderError } from "@/server/errors";
import { addDays, labelDay } from "@/server/time";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ");
const slotSchema = z.object({
  serviceDate: isoDate,
  meal: z.enum(["SANG", "TRUA", "TOI"]),
  dishId: z.coerce.number().int().positive("Chưa chọn món"),
});

export async function addMenuItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    await addMenuItem(db, slotSchema.parse(Object.fromEntries(formData)));
    return "Đã thêm món";
  });
}

export async function removeMenuItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    await removeMenuItem(db, slotSchema.parse(Object.fromEntries(formData)));
    return "Đã bỏ món";
  });
}

export async function copyPreviousWeekAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    const monday = isoDate.parse(formData.get("monday"));
    const { added, skippedLocked } = await copyWeek(db, { fromMonday: addDays(monday, -7), toMonday: monday });
    const locked = skippedLocked ? `, bỏ qua ${skippedLocked} món ở các bữa đã qua giờ chốt` : "";
    return added || skippedLocked
      ? `Đã chép ${added} món từ tuần ${labelDay(addDays(monday, -7))}${locked}`
      : "Tuần trước chưa có thực đơn, hoặc tuần này đã có đủ các món đó";
  });
}

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export async function importMenuAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new OrderError("IMPORT_INVALID", "Chưa chọn file");
    if (file.size > MAX_UPLOAD_BYTES) throw new OrderError("IMPORT_INVALID", "File quá lớn (tối đa 2 MB)");
    const { rows, errors } = await parseMenuWorkbook(await file.arrayBuffer());
    if (errors.length) throw new OrderError("IMPORT_INVALID", "File có lỗi, chưa áp dụng dòng nào", { errors });
    const r = await importMenu(db, { rows });
    return `Đã cập nhật ${r.slots} bữa: thêm ${r.added} món, bỏ ${r.removed} món`;
  });
}

const dishSchema = z.object({
  name: z.string(),
  category: z.string(),
  guestPrice: z.coerce.number({ message: "Giá không hợp lệ" }).int("Giá phải là số nguyên").min(0, "Giá không được âm"),
});

export async function createDishAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    const dish = await createDish(db, dishSchema.parse(Object.fromEntries(formData)));
    return `Đã thêm món "${dish.name}"`;
  });
}

export async function updateDishAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    const id = z.coerce.number().int().positive().parse(formData.get("id"));
    const dish = await updateDish(db, id, dishSchema.parse(Object.fromEntries(formData)));
    return `Đã lưu "${dish.name}"`;
  });
}
