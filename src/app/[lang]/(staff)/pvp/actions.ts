"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { pvpSaveRoom } from "@/server/rounds";
import { setRestrictions } from "@/server/admissions";
import { saveTray } from "@/server/feedback";
import { markDelivery, type MarkDeliveryResult } from "@/server/delivery";
import { OrderError } from "@/server/errors";
import { requireStaff } from "@/server/session";
import { getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

const input = z.object({
  admissionId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  confirm: z.boolean().optional(),
  meals: z
    .array(
      z.object({
        meal: z.enum(["SANG", "TRUA", "TOI"]),
        version: z.number().int().positive().nullable(),
        patientDishId: z.number().int().positive(),
        tags: z.array(z.string().max(40)).max(20),
        choices: z.array(z.string().max(20)).max(5).optional(),
        note: z.string().trim().max(140).optional(),
        guests: z.array(z.object({ dishId: z.number().int().positive(), quantity: z.number().int().min(0).max(50) })).max(20),
      }),
    )
    .min(1)
    .max(3),
});

export type RoomSave = z.input<typeof input>;
export type RoomSaveResult =
  | { ok: true; saved: string[]; failed: { meal: string; code: string; message: string }[] }
  | { ok: false; message: string };

/** PVP02: lưu các bữa vừa hỏi của một phòng. Trả về bữa lưu được và bữa bị từ chối kèm lý do. */
export async function saveRoomAction(raw: RoomSave): Promise<RoomSaveResult> {
  const staff = await requireStaff("pvp");
  const parsed = input.safeParse(raw);
  const locale = await getLocale();
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => tr(locale, i.message)).join("; ") };
  const r = await pvpSaveRoom(db, {
    admissionId: parsed.data.admissionId,
    date: parsed.data.date,
    meals: parsed.data.meals,
    confirmLargeGuestCount: parsed.data.confirm,
    actor: { channel: "PVP", userId: staff.id },
  });
  refresh();
  return { ok: true, saved: r.saved, failed: r.failed.map((f) => ({ ...f, message: tr(locale, f.message) })) };
}

const trayInput = z.object({
  orderId: z.number().int().positive(),
  level: z.enum(["ALL", "HALF", "LITTLE"]),
  reasons: z.array(z.string().max(20)).max(12),
});

export type TraySaveResult = { ok: true } | { ok: false; message: string };

/** PVP03: ghi mức ăn của một khay ngay khi bấm. */
export async function saveTrayAction(raw: z.input<typeof trayInput>): Promise<TraySaveResult> {
  const staff = await requireStaff("pvp");
  const parsed = trayInput.safeParse(raw);
  const locale = await getLocale();
  if (!parsed.success) return { ok: false, message: tr(locale, "Dữ liệu không hợp lệ") };
  try {
    await saveTray(db, { ...parsed.data, actorId: staff.id });
  } catch (e) {
    if (e instanceof OrderError) return { ok: false, message: tr(locale, e.message) };
    throw e;
  }
  // Tải lại phần máy chủ để số "Đã thu x/y" trên tab bữa cập nhật ngay (các hàng giữ trạng thái của chúng).
  refresh();
  return { ok: true };
}

const restrictionInput = z.object({
  admissionId: z.number().int().positive(),
  restrictions: z.array(z.string().max(40)).max(20),
});

export type RestrictionSaveResult = { ok: true; restrictions: string[] } | { ok: false; message: string };

/** PVP07c: Phục vụ phòng sửa kiêng khem của người bệnh (mọi bữa, ghi nhật ký như điều dưỡng sửa). */
export async function setRestrictionsAction(raw: z.input<typeof restrictionInput>): Promise<RestrictionSaveResult> {
  const staff = await requireStaff("pvp");
  const locale = await getLocale();
  const parsed = restrictionInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => tr(locale, i.message)).join("; ") };
  try {
    const r = await setRestrictions(db, { ...parsed.data, by: { channel: "PVP", userId: staff.id } });
    refresh();
    return { ok: true, restrictions: r.restrictions };
  } catch (e) {
    if (e instanceof OrderError) return { ok: false, message: tr(locale, e.message) };
    throw e;
  }
}

const deliveryInput = z.object({
  orderId: z.number().int().positive(),
  action: z.enum(["DELIVER", "NOT_DELIVERED", "UNDO"]),
  reason: z.string().max(20).optional(),
  note: z.string().max(300).optional().nullable(),
});

export type DeliveryMarkResult = ({ ok: true } & MarkDeliveryResult) | { ok: false; message: string };

/** PVP06: đánh dấu đã giao, chưa giao được (kèm lý do) hoặc bỏ đánh dấu một suất. */
export async function markDeliveryAction(raw: z.input<typeof deliveryInput>): Promise<DeliveryMarkResult> {
  const staff = await requireStaff("pvp");
  const locale = await getLocale();
  const parsed = deliveryInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: tr(locale, "Dữ liệu không hợp lệ") };
  const { orderId, action, reason, note } = parsed.data;
  try {
    const r = await markDelivery(db, { ...(action === "NOT_DELIVERED" ? { orderId, action, reason: reason ?? "", note } : { orderId, action }), actorId: staff.id });
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof OrderError) return { ok: false, message: tr(locale, e.message) };
    if (e instanceof z.ZodError) return { ok: false, message: tr(locale, e.issues[0]?.message ?? "Dữ liệu không hợp lệ") };
    throw e;
  }
}
