"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { pvpSaveRoom } from "@/server/rounds";
import { requireStaff } from "@/server/session";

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
  if (!parsed.success) return { ok: false, message: parsed.error.issues.map((i) => i.message).join("; ") };
  const r = await pvpSaveRoom(db, {
    admissionId: parsed.data.admissionId,
    date: parsed.data.date,
    meals: parsed.data.meals,
    confirmLargeGuestCount: parsed.data.confirm,
    actor: { channel: "PVP", userId: staff.id },
  });
  refresh();
  return { ok: true, ...r };
}
