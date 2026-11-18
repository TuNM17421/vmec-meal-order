// Giao suất trên xe (PVP-06, PVP-06b): Phục vụ phòng đánh dấu từng phòng đã giao hoặc chưa giao được.
//  - Đợi phục vụ: phiếu đang mở chưa có kết quả giao. Đã giao: ai giao, lúc nào. Chưa giao được: kèm lý do.
//  - Mở từ DELIVERY_LEAD_MINUTES trước giờ phát tới hết ngày phục vụ. Bỏ đánh dấu được, mọi lần đều ghi order_event.
//  - Không đổi tiền suất ăn, không đổi phiếu: chỉ ghi trạng thái giao.
//  - Hai máy cùng bấm: lần sau thắng, nhưng bấm "Đã giao" khi phiếu đã giao thì giữ người giao đầu và báo lại.

import type { DeliveryStatus, Meal, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { OrderError } from "./errors";
import { serveInstant } from "./feedback";
import { TRAY_CHOICE_LABEL } from "./options";
import { addDays, cutoffInstant, formatServiceDate, toServiceDate, vnInstant, vnToday } from "./time";
import { MEALS } from "./menu";

type Db = PrismaClient;

/** Mở nút Đã giao trước giờ phát bao nhiêu phút (xe rời bếp sớm hơn giờ phát). */
export const DELIVERY_LEAD_MINUTES = 30;

/** Lý do chưa giao được (PVP-06b). */
export const DELIVERY_REASONS = [
  { code: "VANG", label: "Người bệnh vắng (xét nghiệm, chụp phim)", short: "Vắng · đi xét nghiệm, chụp phim" },
  { code: "NHIN_AN", label: "Đang nhịn ăn theo chỉ định", short: "Nhịn ăn theo chỉ định" },
  { code: "RA_VIEN", label: "Đã ra viện", short: "Đã ra viện" },
  { code: "TU_CHOI", label: "Người bệnh từ chối nhận", short: "Từ chối nhận" },
  { code: "KHAC", label: "Lý do khác", short: "Lý do khác" },
] as const;
const REASON_CODES = new Set<string>(DELIVERY_REASONS.map((r) => r.code));

export const DELIVERY_NOTE_MAX = 140;

const ACTION_EVENT = { DELIVER: "DELIVER", NOT_DELIVERED: "NOT_DELIVERED", UNDO: "DELIVERY_UNDO" } as const;
/** Sự kiện giao suất trong order_event: không phải sửa phiếu, nên không tính là "đổi sau giờ chốt". */
export const DELIVERY_ACTIONS: string[] = Object.values(ACTION_EVENT);
/** Điều kiện order_event "đổi sau giờ chốt" dùng chung cho bảng điều phối, badge và màn giao suất. */
export function lateChangeWhere(cutoffAt: Date) {
  return { OR: [{ action: "UPDATE_AFTER_CUTOFF" }, { createdAt: { gt: cutoffAt }, reason: { not: null }, action: { notIn: ["CANCEL_ON_REQUEST", ...DELIVERY_ACTIONS] } }] };
}

/** Từ lúc này mới bấm Đã giao được. */
export function deliveryOpensAt(date: string, meal: Meal): Date {
  return new Date(serveInstant(date, meal).getTime() - DELIVERY_LEAD_MINUTES * 60_000);
}

/** Hết ngày phục vụ (0 giờ hôm sau, giờ Việt Nam) thì khóa. */
export function deliveryClosesAt(date: string): Date {
  return vnInstant(addDays(date, 1), "00:00");
}

export function canDeliver(date: string, meal: Meal, now: Date): boolean {
  const t = now.getTime();
  return t >= deliveryOpensAt(date, meal).getTime() && t < deliveryClosesAt(date).getTime();
}

/** Bữa đang giao của hôm nay: bữa muộn nhất đã mở; trước giờ mở bữa sáng thì là bữa sáng. */
export function currentDeliveryMeal(now: Date): { date: string; meal: Meal } {
  const date = vnToday(now);
  for (const m of [...MEALS].reverse()) if (now.getTime() >= deliveryOpensAt(date, m.meal).getTime()) return { date, meal: m.meal };
  return { date, meal: "SANG" };
}

export type DeliveryRow = {
  orderId: number;
  roomCode: string;
  label: string;
  dietCode: string;
  dietName: string;
  restrictions: string[];
  /** Suất bệnh nhân; null khi phiếu chỉ có suất khách. */
  dish: string | null;
  /** Lựa chọn trong suất cơm: "Gạo lứt thay Cơm trắng". */
  choices: string[];
  guests: { name: string; quantity: number }[];
  /** Bị đổi sau giờ chốt (điều dưỡng, bếp sửa kèm lý do): khay trên xe có thể khác phiếu in. */
  lateChange: boolean;
  status: DeliveryStatus | null;
  at: string | null;
  by: string | null;
  reason: string | null;
  note: string | null;
  /** Đã thu khay (PVP-03): không bỏ đánh dấu được nữa. */
  collected: boolean;
};

export async function deliveryList(
  db: Db,
  params: { departmentId: number; date: string; meal: Meal; now?: Date },
): Promise<{ open: boolean; opensAt: Date; rows: DeliveryRow[] }> {
  const now = params.now ?? new Date();
  const serviceDate = toServiceDate(params.date);
  const rule = await db.mealCutoff.findUnique({ where: { meal: params.meal } });
  const cutoffAt = rule ? cutoffInstant(serviceDate, rule) : null;
  const [orders, tags] = await Promise.all([
    db.mealOrder.findMany({
      where: { serviceDate, meal: params.meal, status: "OPEN", room: { departmentId: params.departmentId }, lines: { some: {} } },
      include: {
        room: true,
        admission: { include: { diet: true } },
        lines: { include: { dish: true } },
        feedback: { select: { id: true } },
        events: { where: cutoffAt ? lateChangeWhere(cutoffAt) : { action: "UPDATE_AFTER_CUTOFF" }, select: { id: true }, take: 1 },
      },
      orderBy: { room: { code: "asc" } },
    }),
    db.restrictionTag.findMany(),
  ]);
  const staffIds = [...new Set(orders.map((o) => o.deliveredById).filter((x): x is number => x !== null))];
  const staff = staffIds.length ? await db.staffUser.findMany({ where: { id: { in: staffIds } }, select: { id: true, displayName: true } }) : [];
  const staffName = new Map(staff.map((s) => [s.id, s.displayName]));
  const tagLabel = new Map(tags.map((t) => [t.code, t.label]));
  return {
    open: canDeliver(params.date, params.meal, now),
    opensAt: deliveryOpensAt(params.date, params.meal),
    rows: orders.map((o) => {
      const p = o.lines.find((l) => l.kind === "PATIENT");
      const restricted = [...new Set([...o.admission.restrictions, ...(p?.tags ?? [])])];
      return {
        orderId: o.id,
        roomCode: o.room.code,
        label: o.admission.label,
        dietCode: o.admission.dietCode,
        dietName: o.admission.diet.name,
        restrictions: restricted.map((c) => tagLabel.get(c) ?? c),
        dish: p?.dish.name ?? null,
        choices: (p?.choices ?? []).map((c) => TRAY_CHOICE_LABEL[c]).filter(Boolean),
        guests: o.lines.filter((l) => l.kind === "GUEST").map((l) => ({ name: l.dish.name, quantity: l.quantity })),
        lateChange: o.events.length > 0,
        status: o.deliveryStatus,
        at: o.deliveredAt?.toISOString() ?? null,
        by: o.deliveredById ? (staffName.get(o.deliveredById) ?? null) : null,
        reason: o.deliveryReason,
        note: o.deliveryNote,
        collected: !!o.feedback,
      };
    }),
  };
}

const markSchema = z.discriminatedUnion("action", [
  z.object({ orderId: z.number().int().positive(), action: z.literal("DELIVER") }),
  z.object({
    orderId: z.number().int().positive(),
    action: z.literal("NOT_DELIVERED"),
    reason: z.string().refine((c) => REASON_CODES.has(c), "Chọn lý do"),
    note: z.string().max(DELIVERY_NOTE_MAX * 2).optional().nullable(),
  }),
  z.object({ orderId: z.number().int().positive(), action: z.literal("UNDO") }),
]);
export type MarkDeliveryInput = z.input<typeof markSchema>;

export type MarkDeliveryResult = {
  status: DeliveryStatus | null;
  at: string | null;
  by: string | null;
  /** Bấm Đã giao khi máy khác đã giao trước: giữ người giao đầu. */
  already: boolean;
};


export async function markDelivery(db: Db, params: MarkDeliveryInput & { actorId?: number; now?: Date }): Promise<MarkDeliveryResult> {
  const now = params.now ?? new Date();
  const input = markSchema.parse(params);
  return db.$transaction(async (tx) => {
    // Khóa dòng phiếu để hai máy bấm cùng lúc không ghi chồng nhật ký sai thứ tự.
    await tx.$queryRaw`SELECT id FROM "meal_order" WHERE id = ${input.orderId} FOR UPDATE`;
    const order = await tx.mealOrder.findUnique({ where: { id: input.orderId }, include: { feedback: { select: { id: true } } } });
    if (!order || order.status !== "OPEN") throw new OrderError("ORDER_NOT_FOUND", "Không tìm thấy suất ăn này");
    const date = formatServiceDate(order.serviceDate);
    if (!canDeliver(date, order.meal, now)) {
      throw new OrderError("NOT_SERVED", now < deliveryOpensAt(date, order.meal) ? "Chưa tới giờ giao bữa này" : "Đã hết ngày phục vụ của bữa này");
    }
    const who = async (id: number | null) => (id ? ((await tx.staffUser.findUnique({ where: { id }, select: { displayName: true } }))?.displayName ?? null) : null);
    if (input.action === "DELIVER" && order.deliveryStatus === "DELIVERED") {
      return { status: order.deliveryStatus, at: order.deliveredAt?.toISOString() ?? null, by: await who(order.deliveredById), already: order.deliveredById !== (params.actorId ?? null) };
    }
    if (order.feedback && input.action !== "DELIVER") throw new OrderError("IN_USE", "Đã thu khay suất này, không sửa trạng thái giao được");
    const before = { status: order.deliveryStatus, reason: order.deliveryReason, note: order.deliveryNote };
    const data =
      input.action === "DELIVER"
        ? { deliveryStatus: "DELIVERED" as const, deliveredAt: now, deliveredById: params.actorId ?? null, deliveryReason: null, deliveryNote: null }
        : input.action === "NOT_DELIVERED"
          ? {
              deliveryStatus: "NOT_DELIVERED" as const,
              deliveredAt: now,
              deliveredById: params.actorId ?? null,
              deliveryReason: input.reason,
              deliveryNote: input.note?.replace(/\s+/g, " ").trim().slice(0, DELIVERY_NOTE_MAX) || null,
            }
          : { deliveryStatus: null, deliveredAt: null, deliveredById: null, deliveryReason: null, deliveryNote: null };
    const saved = await tx.mealOrder.update({ where: { id: order.id }, data });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        action: ACTION_EVENT[input.action],
        channel: "PVP",
        actorId: params.actorId ?? null,
        reason: input.action === "NOT_DELIVERED" ? (DELIVERY_REASONS.find((r) => r.code === input.reason)!.label + (data.deliveryNote ? `: ${data.deliveryNote}` : "")) : null,
        before,
        after: { status: saved.deliveryStatus, reason: saved.deliveryReason, note: saved.deliveryNote },
        createdAt: now,
      },
    });
    return { status: saved.deliveryStatus, at: saved.deliveredAt?.toISOString() ?? null, by: await who(saved.deliveredById), already: false };
  });
}
