// Thu khay (PVP-03), đánh giá bữa ăn của người nhà và báo cáo tuần cho bếp trưởng (BEP-05).
//  - Mỗi phiếu có tối đa một dòng thu khay và một dòng đánh giá; ghi lại thì sửa dòng cũ.
//  - Chỉ ghi được sau giờ phát của bữa (bữa đã tới phòng), chỉ cho phiếu đang mở có suất bệnh nhân.

import type { EatenLevel, Meal, Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { OrderError } from "./errors";
import { MEALS } from "./menu";
import { addDays, formatServiceDate, toServiceDate, vnInstant, vnToday } from "./time";

type Db = PrismaClient;

/** Giờ phát cơm tới phòng (mock, bếp xác nhận lại). Trước giờ này chưa thu khay, chưa đánh giá. */
// Khung giờ phát theo bếp (xác nhận 11/11/2026). Mở thu khay và đánh giá từ giờ bắt đầu phát.
export const MEAL_SERVE_TIME: Record<Meal, string> = { SANG: "07:00", TRUA: "11:00", TOI: "18:00" };
export const MEAL_SERVE_END: Record<Meal, string> = { SANG: "08:00", TRUA: "12:00", TOI: "19:00" };

export const EATEN_LEVELS: { level: EatenLevel; label: string }[] = [
  { level: "ALL", label: "Hết" },
  { level: "HALF", label: "Một nửa" },
  { level: "LITTLE", label: "Ít" },
];

/** Lý do bỏ thừa PVP chọn khi thu khay (hiện khi chọn Một nửa hoặc Ít). */
export const TRAY_REASONS = [
  { code: "KHAU_VI", label: "Không hợp khẩu vị" },
  { code: "NHAT", label: "Nhạt" },
  { code: "MAN", label: "Mặn" },
  { code: "NGUOI", label: "Nguội" },
  { code: "DAI", label: "Dai, cứng" },
  { code: "XUONG", label: "Nhiều xương" },
  { code: "IT_THIT", label: "Ít thịt" },
  { code: "NHIEU", label: "Nhiều quá" },
  { code: "MET", label: "Mệt, không ăn được" },
] as const;

/** Nhận xét nhanh người nhà chọn khi đánh giá. */
export const RATING_TAGS = [
  { code: "NGON", label: "Ngon", good: true },
  { code: "DUNG_GIO", label: "Đúng giờ", good: true },
  { code: "NONG", label: "Còn nóng", good: true },
  { code: "NHAT", label: "Nhạt", good: false },
  { code: "MAN", label: "Mặn", good: false },
  { code: "NGUOI", label: "Nguội", good: false },
  { code: "IT", label: "Ít", good: false },
  { code: "TRE", label: "Giao trễ", good: false },
  { code: "SAI_MON", label: "Sai món", good: false },
] as const;

const TRAY_CODES = new Set<string>(TRAY_REASONS.map((r) => r.code));
const RATING_CODES = new Set<string>(RATING_TAGS.map((r) => r.code));
const trayLabel = new Map<string, string>(TRAY_REASONS.map((r) => [r.code, r.label]));
const ratingLabel = new Map<string, string>(RATING_TAGS.map((r) => [r.code, r.label]));

export const COMMENT_MAX = 300;

/** Thời điểm phát bữa `meal` của ngày `date`. */
export function serveInstant(date: string, meal: Meal): Date {
  return vnInstant(date, MEAL_SERVE_TIME[meal]);
}

export function isServed(date: string, meal: Meal, now: Date): boolean {
  return now.getTime() >= serveInstant(date, meal).getTime();
}

/** Bữa gần nhất đã phát tính tới `now` (để PVP-03 mở sẵn đúng bữa). */
export function lastServedMeal(now: Date): { date: string; meal: Meal } {
  const today = vnToday(now);
  for (const m of [...MEALS].reverse()) if (isServed(today, m.meal, now)) return { date: today, meal: m.meal };
  return { date: addDays(today, -1), meal: "TOI" };
}

/** Che chuỗi số dài (số điện thoại, số hồ sơ) người nhà lỡ gõ vào nhận xét. */
export function scrubComment(text: string | null | undefined): string | null {
  const t = (text ?? "").replace(/\s+/g, " ").trim().slice(0, COMMENT_MAX);
  if (!t) return null;
  return t.replace(/(?:\d[\s.-]?){8,}\d/g, "***");
}

// ---------------------------------------------------------------- thu khay (PVP-03)

export type TrayRow = {
  orderId: number;
  roomCode: string;
  label: string;
  dish: string;
  guests: number;
  level: EatenLevel | null;
  reasons: string[];
};

export async function trayList(
  db: Db,
  params: { departmentId: number; date: string; meal: Meal; now?: Date },
): Promise<{ served: boolean; serveAt: Date; rows: TrayRow[] }> {
  const now = params.now ?? new Date();
  const orders = await db.mealOrder.findMany({
    where: {
      serviceDate: toServiceDate(params.date),
      meal: params.meal,
      status: "OPEN",
      // Chỉ khay đã giao tới phòng (PVP-06) mới thu.
      deliveryStatus: "DELIVERED",
      room: { departmentId: params.departmentId },
      lines: { some: { kind: "PATIENT" } },
    },
    include: { room: true, admission: true, lines: { include: { dish: true } }, feedback: true },
    orderBy: { room: { code: "asc" } },
  });
  return {
    served: isServed(params.date, params.meal, now),
    serveAt: serveInstant(params.date, params.meal),
    rows: orders.map((o) => ({
      orderId: o.id,
      roomCode: o.room.code,
      label: o.admission.label,
      dish: o.lines.find((l) => l.kind === "PATIENT")!.dish.name,
      guests: o.lines.filter((l) => l.kind === "GUEST").reduce((s, l) => s + l.quantity, 0),
      level: o.feedback?.eatenLevel ?? null,
      reasons: o.feedback?.reasons ?? [],
    })),
  };
}

const traySchema = z.object({
  orderId: z.number().int().positive(),
  level: z.enum(["ALL", "HALF", "LITTLE"]),
  reasons: z.array(z.string()).max(TRAY_REASONS.length).default([]),
});

export async function saveTray(
  db: Db,
  params: z.input<typeof traySchema> & { actorId?: number; now?: Date },
) {
  const now = params.now ?? new Date();
  const input = traySchema.parse(params);
  const order = await db.mealOrder.findUnique({ where: { id: input.orderId }, include: { lines: true } });
  if (!order || order.status !== "OPEN" || !order.lines.some((l) => l.kind === "PATIENT")) {
    throw new OrderError("ORDER_NOT_FOUND", "Không tìm thấy suất ăn này");
  }
  if (!isServed(formatServiceDate(order.serviceDate), order.meal, now)) {
    throw new OrderError("NOT_SERVED", "Bữa này chưa phát, chưa thu khay được");
  }
  if (order.deliveryStatus !== "DELIVERED") throw new OrderError("NOT_SERVED", "Suất này chưa giao, chưa thu khay được");
  // Ăn hết thì không có lý do bỏ thừa; mã lạ bị bỏ qua.
  const reasons = input.level === "ALL" ? [] : [...new Set(input.reasons)].filter((c) => TRAY_CODES.has(c));
  const data = { eatenLevel: input.level, reasons, collectedById: params.actorId ?? null, collectedAt: now };
  // Trong giao dịch để kèm mã máy (server/db.ts): máy vừa ghi không thấy báo "thay đổi từ máy khác".
  const [r] = await db.$transaction([db.trayFeedback.upsert({ where: { orderId: order.id }, create: { orderId: order.id, ...data }, update: data })]);
  return r;
}

// ---------------------------------------------------------------- đánh giá của người nhà

/** Số ngày gần đây người nhà còn đánh giá được (hôm nay và hôm qua). */
export const RATING_DAYS = 2;

export type RateableMeal = {
  orderId: number;
  date: string;
  meal: Meal;
  dish: string;
  rating: { stars: number; tags: string[]; comment: string | null } | null;
};

/** Các bữa đã phát gần đây của lượt nằm viện, mới nhất trước. */
export async function rateableMeals(db: Db, params: { admissionId: number; now?: Date }): Promise<RateableMeal[]> {
  const now = params.now ?? new Date();
  const today = vnToday(now);
  const orders = await db.mealOrder.findMany({
    where: {
      admissionId: params.admissionId,
      status: "OPEN",
      serviceDate: { gte: toServiceDate(addDays(today, -(RATING_DAYS - 1))), lte: toServiceDate(today) },
      lines: { some: { kind: "PATIENT" } },
    },
    include: { lines: { include: { dish: true } }, rating: true },
  });
  const order = (m: Meal) => MEALS.findIndex((x) => x.meal === m);
  return orders
    .filter((o) => isServed(formatServiceDate(o.serviceDate), o.meal, now))
    .sort((a, b) => b.serviceDate.getTime() - a.serviceDate.getTime() || order(b.meal) - order(a.meal))
    .map((o) => ({
      orderId: o.id,
      date: formatServiceDate(o.serviceDate),
      meal: o.meal,
      dish: o.lines.find((l) => l.kind === "PATIENT")!.dish.name,
      rating: o.rating ? { stars: o.rating.stars, tags: o.rating.tags, comment: o.rating.comment } : null,
    }));
}

const ratingSchema = z.object({
  orderId: z.number().int().positive(),
  stars: z.number().int().min(1, "Chọn số sao").max(5),
  tags: z.array(z.string()).max(RATING_TAGS.length).default([]),
  comment: z.string().max(COMMENT_MAX * 2).optional().nullable(),
});

export async function rateMeal(
  db: Db,
  params: z.input<typeof ratingSchema> & { admissionId: number; now?: Date },
) {
  const input = ratingSchema.parse(params);
  const meals = await rateableMeals(db, { admissionId: params.admissionId, now: params.now });
  if (!meals.some((m) => m.orderId === input.orderId)) {
    throw new OrderError("NOT_RATEABLE", "Bữa này chưa phát hoặc đã quá hạn đánh giá");
  }
  const data = {
    stars: input.stars,
    tags: [...new Set(input.tags)].filter((t) => RATING_CODES.has(t)),
    comment: scrubComment(input.comment),
  };
  const [r] = await db.$transaction([db.mealRating.upsert({ where: { orderId: input.orderId }, create: { orderId: input.orderId, ...data }, update: data })]);
  return r;
}

// ---------------------------------------------------------------- báo cáo tuần (BEP-05)

export type WeeklyReport = {
  monday: string;
  sunday: string;
  served: number;
  collected: number;
  /** Phần trăm trên số khay đã phát. */
  pctAll: number;
  pctWaste: number;
  pctMissing: number;
  dishes: { name: string; served: number; collected: number; waste: number; pctWaste: number; reasons: { label: string; count: number }[] }[];
  ratings: {
    count: number;
    average: number | null;
    stars: number[]; // stars[i] = số lượt i+1 sao
    tags: { code: string; label: string; good: boolean; count: number }[];
    comments: { roomCode: string; date: string; meal: Meal; dish: string; stars: number; comment: string }[];
  };
};

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

export async function weeklyReport(db: Db, params: { monday: string; now?: Date }): Promise<WeeklyReport> {
  const now = params.now ?? new Date();
  const sunday = addDays(params.monday, 6);
  const where: Prisma.MealOrderWhereInput = {
    status: "OPEN",
    serviceDate: { gte: toServiceDate(params.monday), lte: toServiceDate(sunday) },
    lines: { some: { kind: "PATIENT" } },
  };
  const orders = (
    await db.mealOrder.findMany({
      where,
      include: { room: true, lines: { where: { kind: "PATIENT" }, include: { dish: true } }, feedback: true, rating: true },
    })
  ).filter((o) => isServed(formatServiceDate(o.serviceDate), o.meal, now));

  const byDish = new Map<string, { served: number; collected: number; waste: number; reasons: Map<string, number> }>();
  let collected = 0;
  let all = 0;
  let waste = 0;
  for (const o of orders) {
    const name = o.lines[0].dish.name;
    const d = byDish.get(name) ?? { served: 0, collected: 0, waste: 0, reasons: new Map() };
    byDish.set(name, d);
    d.served++;
    if (!o.feedback) continue;
    collected++;
    d.collected++;
    if (o.feedback.eatenLevel === "ALL") {
      all++;
      continue;
    }
    waste++;
    d.waste++;
    for (const r of o.feedback.reasons) d.reasons.set(r, (d.reasons.get(r) ?? 0) + 1);
  }

  const rated = orders.filter((o) => o.rating);
  const stars = [0, 0, 0, 0, 0];
  const tagCount = new Map<string, number>();
  for (const o of rated) {
    stars[o.rating!.stars - 1]++;
    for (const t of o.rating!.tags) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  }

  return {
    monday: params.monday,
    sunday,
    served: orders.length,
    collected,
    pctAll: pct(all, orders.length),
    pctWaste: pct(waste, orders.length),
    pctMissing: pct(orders.length - collected, orders.length),
    dishes: [...byDish.entries()]
      .filter(([, d]) => d.collected > 0)
      .map(([name, d]) => ({
        name,
        served: d.served,
        collected: d.collected,
        waste: d.waste,
        pctWaste: pct(d.waste, d.collected),
        reasons: [...d.reasons.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([code, count]) => ({ label: trayLabel.get(code) ?? code, count })),
      }))
      .sort((a, b) => b.pctWaste - a.pctWaste || b.collected - a.collected || a.name.localeCompare(b.name, "vi")),
    ratings: {
      count: rated.length,
      average: rated.length ? Math.round((rated.reduce((s, o) => s + o.rating!.stars, 0) / rated.length) * 10) / 10 : null,
      stars,
      tags: RATING_TAGS.map((t) => ({ code: t.code, label: t.label, good: t.good, count: tagCount.get(t.code) ?? 0 })).filter((t) => t.count > 0),
      comments: rated
        .filter((o) => o.rating!.comment)
        .sort((a, b) => b.rating!.updatedAt.getTime() - a.rating!.updatedAt.getTime())
        .slice(0, 50)
        .map((o) => ({
          roomCode: o.room.code,
          date: formatServiceDate(o.serviceDate),
          meal: o.meal,
          dish: o.lines[0].dish.name,
          stars: o.rating!.stars,
          comment: o.rating!.comment!,
        })),
    },
  };
}

export { ratingLabel, trayLabel };
