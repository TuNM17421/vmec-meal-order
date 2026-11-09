"use server";

import { refresh } from "next/cache";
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
  planMenuImport,
  removeMenuItem,
  type ImportPlan,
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
  const staff = await requireStaff("kitchen");
  return runAction(async () => {
    const { flagged } = await removeMenuItem(db, { ...slotSchema.parse(Object.fromEntries(formData)), actorId: staff.id });
    return flagged.length
      ? `Đã bỏ món. ${flagged.length} phiếu đã chọn món này được đánh dấu để chọn lại.`
      : "Đã bỏ món";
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

export type ImportState = {
  ok: boolean;
  message: string;
  rows?: { row: number; message: string }[];
  /** Bước 2: kết quả kiểm tra, chưa ghi gì. */
  plan?: ImportPlan;
  fileName?: string;
  /** Bước 3: đã đăng. */
  published?: boolean;
} | null;

/**
 * Nhập thực đơn từ Excel theo 3 bước: tải file, kiểm tra (xem trước), đăng.
 * Bước đăng đọc lại file và kiểm tra lại từ đầu, không tin kết quả xem trước gửi từ trình duyệt.
 */
export async function importMenuAction(_: ImportState, formData: FormData): Promise<ImportState> {
  const staff = await requireStaff("kitchen");
  const intent = formData.get("intent") === "publish" ? "publish" : "check";
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Chưa chọn file" };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: "File quá lớn (tối đa 2 MB)" };
  const { rows, errors } = await parseMenuWorkbook(await file.arrayBuffer());
  if (errors.length) return { ok: false, message: "File có lỗi, sửa rồi tải lại", rows: errors, fileName: file.name };
  const plan = await planMenuImport(db, { rows });
  if (plan.errors.length) {
    return { ok: false, message: "File có lỗi, sửa rồi tải lại", rows: plan.errors, plan, fileName: file.name };
  }
  if (intent === "check") {
    return { ok: true, message: "Kiểm tra xong, chưa đăng", plan, fileName: file.name };
  }
  try {
    const r = await importMenu(db, { rows, actorId: staff.id });
    refresh();
    const flagged = r.flagged ? ` ${r.flagged} phiếu được đánh dấu để chọn lại món.` : "";
    return {
      ok: true,
      published: true,
      message: `Đã đăng ${r.slots} bữa: thêm ${r.added} món, bỏ ${r.removed} món.${flagged}`,
    };
  } catch (e) {
    if (e instanceof OrderError) {
      const rows = (e.details as { errors?: { row: number; message: string }[] } | undefined)?.errors;
      return { ok: false, message: e.message, rows };
    }
    throw e;
  }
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
