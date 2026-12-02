// Mọi quy tắc nghiệp vụ của phiếu bữa ăn nằm ở file này.
// Mỗi phòng (lượt nằm viện), mỗi ngày, mỗi bữa có đúng MỘT phiếu.
// Đặt lần đầu tạo phiếu; mọi lần đổi sau đó sửa chính phiếu đó.

import { timingSafeEqual } from "node:crypto";
import {
  Prisma,
  type Channel,
  type Meal,
  type PrismaClient,
} from "@prisma/client";
import { z } from "zod";
import { OrderError } from "./errors";
import { audit, whoIs } from "./audit";
import { TRAY_CHOICE_CODES, admissionTrack, mealOptions } from "./options";
import { cutoffInstant, formatServiceDate, isPastCutoff, toServiceDate, vnToday } from "./time";
import type { Signature } from "./signature";

/** Trên số suất khách này trong một bữa thì phải xác nhận lại để tránh bấm nhầm. */
export const GUEST_CONFIRM_THRESHOLD = 10;
/** Sai mã xác thực quá số lần này thì khóa tạm. */
export const MAX_CODE_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

export type Actor = { channel: Channel; userId?: number };

const lineSchema = z.object({
  dishId: z.number().int().positive(),
  tags: z.array(z.string().min(1)).max(20).default([]),
  /** Lựa chọn trong suất cơm (gạo lứt, sữa chua). Chỉ dùng cho suất bệnh nhân chọn Suất cơm. */
  choices: z.array(z.string().min(1)).max(5).default([]),
  note: z.string().trim().max(300).optional(),
});

const saveOrderSchema = z.object({
  admissionId: z.number().int().positive(),
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  meal: z.enum(["SANG", "TRUA", "TOI"]),
  expectedVersion: z.number().int().positive().nullable(),
  patient: lineSchema,
  guests: z.array(lineSchema.omit({ choices: true }).extend({ quantity: z.number().int().min(1) })).default([]),
  confirmLargeGuestCount: z.boolean().default(false),
  override: z.object({ reason: z.string().trim().min(3) }).optional(),
});

export type SaveOrderInput = z.input<typeof saveOrderSchema> & {
  actor: Actor;
  now?: Date;
  /** Chữ ký xác nhận suất khách (BN-03c), đã kiểm tra ở patientSaveOrder; ghi vào order_event của lần lưu này. */
  signature?: Signature;
};

export type OrderSnapshot = {
  orderId: number;
  version: number;
  status: string;
  lines: { kind: string; dishId: number; quantity: number; tags: string[]; choices: string[]; note: string | null }[];
};

function snapshot(order: {
  id: number;
  version: number;
  status: string;
  lines: { kind: string; dishId: number; quantity: number; tags: string[]; choices: string[]; note: string | null }[];
}): OrderSnapshot {
  return {
    orderId: order.id,
    version: order.version,
    status: order.status,
    lines: order.lines
      .map((l) => ({ kind: l.kind, dishId: l.dishId, quantity: l.quantity, tags: l.tags, choices: l.choices, note: l.note }))
      .sort((a, b) => (a.kind === b.kind ? a.dishId - b.dishId : a.kind === "PATIENT" ? -1 : 1)),
  };
}

async function getCutoffRule(tx: Tx, meal: Meal) {
  const rule = await tx.mealCutoff.findUnique({ where: { meal } });
  if (!rule) throw new OrderError("NO_CUTOFF_CONFIG", `Chưa cấu hình giờ chốt cho bữa ${meal}`);
  return rule;
}

/**
 * Đặt mới hoặc sửa phiếu của một bữa.
 * - Chưa có phiếu: tạo phiếu, expectedVersion phải là null.
 * - Đã có phiếu: expectedVersion phải bằng version hiện tại (khóa lạc quan).
 * Trả về phiếu sau khi lưu.
 */
export async function saveOrder(db: Db, rawInput: SaveOrderInput): Promise<OrderSnapshot> {
  const { actor, now = new Date(), signature, ...rest } = rawInput;
  const signed = signature ? { signer: signature.signer, signature: signature.path } : {};
  const input = saveOrderSchema.parse(rest);
  const serviceDate = toServiceDate(input.serviceDate);
  const meal = input.meal as Meal;

  try {
    return await db.$transaction(async (tx) => {
      const admission = await tx.admission.findUnique({ where: { id: input.admissionId } });
      if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
      if (admission.dischargedAt) throw new OrderError("ADMISSION_CLOSED", "Bệnh nhân đã ra viện");

      const rule = await getCutoffRule(tx, meal);
      const past = isPastCutoff(serviceDate, rule, now);
      if (past) {
        if (!input.override) {
          throw new OrderError("CUTOFF_PASSED", "Bữa này đã qua giờ chốt");
        }
        if (actor.channel !== "NURSE" && actor.channel !== "KITCHEN") {
          throw new OrderError("OVERRIDE_NOT_ALLOWED", "Chỉ điều dưỡng hoặc bếp được sửa sau giờ chốt");
        }
      }

      const allLines = [input.patient, ...input.guests];
      // Suất bệnh nhân theo thực đơn của khoa; suất khách theo thực đơn Chung.
      const track = await admissionTrack(tx, admission.id);
      const patientOptions = (await mealOptions(tx, { date: input.serviceDate, track, meals: [meal] })).get(meal) ?? [];
      const guestOptions =
        track === "CHUNG" ? patientOptions : ((await mealOptions(tx, { date: input.serviceDate, track: "CHUNG", meals: [meal] })).get(meal) ?? []);
      const missing = [
        ...(patientOptions.some((o) => o.dishId === input.patient.dishId) ? [] : [input.patient.dishId]),
        ...input.guests.filter((g) => !guestOptions.some((o) => o.dishId === g.dishId)).map((g) => g.dishId),
      ];
      if (missing.length) {
        throw new OrderError("DISH_NOT_ON_MENU", "Có món không nằm trong thực đơn của bữa này", { dishIds: [...new Set(missing)] });
      }
      const isTray = patientOptions.find((o) => o.dishId === input.patient.dishId)?.kind === "MAM";
      const choices = isTray ? [...new Set(input.patient.choices)] : [];
      const badChoice = choices.filter((c) => !TRAY_CHOICE_CODES.includes(c));
      if (badChoice.length) throw new OrderError("INVALID_TAG", "Lựa chọn trong suất cơm không hợp lệ", { choices: badChoice });

      const tagCodes = [...new Set(allLines.flatMap((l) => l.tags))];
      if (tagCodes.length) {
        const known = await tx.restrictionTag.findMany({ where: { code: { in: tagCodes } }, select: { code: true } });
        const knownSet = new Set(known.map((t) => t.code));
        const unknown = tagCodes.filter((c) => !knownSet.has(c));
        if (unknown.length) throw new OrderError("INVALID_TAG", "Tag kiêng khem không hợp lệ", { tags: unknown });
      }

      const guestTotal = input.guests.reduce((s, g) => s + g.quantity, 0);
      if (guestTotal > GUEST_CONFIRM_THRESHOLD && !input.confirmLargeGuestCount) {
        throw new OrderError("NEEDS_CONFIRMATION", `Bữa này đặt ${guestTotal} suất khách, cần xác nhận lại`, {
          guestTotal,
        });
      }

      const lineData = [
        { kind: "PATIENT" as const, dishId: input.patient.dishId, quantity: 1, tags: input.patient.tags, choices, note: input.patient.note ?? null },
        ...input.guests.map((g) => ({ kind: "GUEST" as const, dishId: g.dishId, quantity: g.quantity, tags: g.tags, choices: [], note: g.note ?? null })),
      ];

      const existing = await tx.mealOrder.findUnique({
        where: { admissionId_serviceDate_meal: { admissionId: admission.id, serviceDate, meal } },
        include: { lines: true },
      });

      if (!existing) {
        if (input.expectedVersion !== null) {
          throw new OrderError("VERSION_CONFLICT", "Phiếu không còn như lúc bạn mở, vui lòng tải lại", { current: null });
        }
        const created = await tx.mealOrder.create({
          data: {
            admissionId: admission.id,
            roomId: admission.roomId,
            serviceDate,
            meal,
            lines: { create: lineData },
          },
          include: { lines: true },
        });
        const after = snapshot(created);
        await tx.orderEvent.create({
          data: {
            orderId: created.id,
            action: "CREATE",
            channel: actor.channel,
            actorId: actor.userId,
            reason: input.override?.reason,
            ...signed,
            after: after as unknown as Prisma.InputJsonValue,
          },
        });
        return after;
      }

      const before = snapshot(existing);
      // Phiếu đã hủy (người bệnh tự hủy rồi đổi ý) được mở lại nếu bữa còn trước giờ chốt:
      // vẫn là chính phiếu đó, ghi REOPEN vào lịch sử.
      const reopening = existing.status === "CANCELLED";
      if (input.expectedVersion !== existing.version) {
        throw new OrderError("VERSION_CONFLICT", "Phiếu vừa được người khác sửa, vui lòng xem lại", { current: before });
      }

      // Khóa lạc quan: chỉ cập nhật nếu version vẫn đúng như lúc đọc.
      const bumped = await tx.mealOrder.updateMany({
        where: { id: existing.id, version: existing.version },
        data: { version: { increment: 1 }, needsReview: false, status: "OPEN" },
      });
      if (bumped.count === 0) {
        throw new OrderError("VERSION_CONFLICT", "Phiếu vừa được người khác sửa, vui lòng xem lại", { current: before });
      }
      await tx.orderLine.deleteMany({ where: { orderId: existing.id } });
      await tx.orderLine.createMany({ data: lineData.map((l) => ({ ...l, orderId: existing.id })) });

      const updated = await tx.mealOrder.findUniqueOrThrow({ where: { id: existing.id }, include: { lines: true } });
      const after = snapshot(updated);
      await tx.orderEvent.create({
        data: {
          orderId: existing.id,
          action: reopening ? "REOPEN" : past ? "UPDATE_AFTER_CUTOFF" : "UPDATE",
          channel: actor.channel,
          actorId: actor.userId,
          reason: input.override?.reason,
          ...signed,
          before: before as unknown as Prisma.InputJsonValue,
          after: after as unknown as Prisma.InputJsonValue,
        },
      });
      return after;
    });
  } catch (err) {
    // Hai người cùng tạo phiếu đầu tiên một lúc: ràng buộc duy nhất chặn người thứ hai.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new OrderError("VERSION_CONFLICT", "Phiếu vừa được tạo bởi người khác, vui lòng xem lại");
    }
    throw err;
  }
}

/**
 * Ra viện: đóng lượt nằm viện để phòng nhận người mới. KHÔNG tự hủy phiếu.
 * Chưa nối Orion Health nên hệ thống không tự biết giờ ra viện chính xác; người bệnh phải nhắc
 * hủy (xem cancelUpcomingOrders), nếu không phiếu vẫn được nấu và tính tiền.
 * Trả về các phiếu còn mở để màn hình nhắc điều dưỡng hỏi người bệnh.
 */
export async function dischargeAdmission(
  db: Db,
  params: { admissionId: number; at?: Date; actor: Actor },
): Promise<{ openOrders: number[] }> {
  const at = params.at ?? new Date();
  return db.$transaction(async (tx) => {
    const admission = await tx.admission.findUnique({ where: { id: params.admissionId }, include: { room: { select: { code: true } } } });
    if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
    if (!admission.dischargedAt) {
      await tx.admission.update({ where: { id: admission.id }, data: { dischargedAt: at } });
      await audit(tx, await whoIs(tx, params.actor), {
        category: "ADMISSION",
        action: "DISCHARGE",
        summary: `Cho ${admission.label} ra viện, trả phòng ${admission.room.code}`,
        subject: admission.label,
        roomCode: admission.room.code,
        admissionId: admission.id,
        after: { dischargedAt: at.toISOString() },
      });
    }
    const open = await tx.mealOrder.findMany({
      where: { admissionId: admission.id, status: "OPEN", serviceDate: { gte: toServiceDate(vnToday(at)) } },
      select: { id: true },
      orderBy: [{ serviceDate: "asc" }, { meal: "asc" }],
    });
    return { openOrders: open.map((o) => o.id) };
  });
}

/**
 * Hủy các phiếu chưa qua giờ chốt của một lượt nằm viện, khi người bệnh hoặc người nhà yêu cầu
 * (thường là lúc ra viện). Dùng được cả sau khi đã bấm ra viện, nếu bữa chưa chốt.
 * Phiếu đã chốt giữ nguyên và vẫn tính tiền.
 */
export async function cancelUpcomingOrders(
  db: Db,
  params: {
    admissionId: number;
    reason: string;
    /** Chỉ hủy các phiếu này (người bệnh chọn bữa muốn hủy). Bỏ trống: mọi phiếu chưa chốt. */
    orderIds?: number[];
    now?: Date;
    actor: Actor;
  },
): Promise<{ cancelled: number[]; kept: number[] }> {
  const now = params.now ?? new Date();
  const reason = params.reason.trim();
  if (reason.length < 3) throw new OrderError("CANCEL_REASON_REQUIRED", "Cần ghi lý do hủy");
  return db.$transaction(async (tx) => {
    const admission = await tx.admission.findUnique({ where: { id: params.admissionId } });
    if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");

    const rules = new Map((await tx.mealCutoff.findMany()).map((r) => [r.meal, r]));
    const orders = await tx.mealOrder.findMany({
      where: {
        admissionId: admission.id,
        status: "OPEN",
        ...(params.orderIds ? { id: { in: params.orderIds } } : {}),
      },
      include: { lines: true },
    });

    const cancelled: number[] = [];
    const kept: number[] = [];
    for (const order of orders) {
      const rule = rules.get(order.meal);
      if (!rule) throw new OrderError("NO_CUTOFF_CONFIG", `Chưa cấu hình giờ chốt cho bữa ${order.meal}`);
      if (isPastCutoff(order.serviceDate, rule, now)) {
        kept.push(order.id);
        continue;
      }
      const before = snapshot(order);
      await tx.mealOrder.update({
        where: { id: order.id },
        data: { status: "CANCELLED", version: { increment: 1 } },
      });
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          action: "CANCEL_ON_REQUEST",
          channel: params.actor.channel,
          actorId: params.actor.userId,
          reason,
          before: before as unknown as Prisma.InputJsonValue,
        },
      });
      cancelled.push(order.id);
    }
    return { cancelled, kept };
  });
}

export type UpcomingOrder = {
  orderId: number;
  version: number;
  serviceDate: string;
  meal: Meal;
  patientDish: string;
  patientDishId: number;
  /** Chế độ ăn hợp với món suất bệnh nhân (rỗng = món chưa khai báo). */
  patientDishDiets: string[];
  guests: number;
  /** Giờ chốt của bữa (null nếu chưa cấu hình). */
  cutoffAt: Date | null;
  /** Đã qua giờ chốt: không hủy được, vẫn tính tiền. */
  locked: boolean;
  needsReview: boolean;
};

/** Các phiếu còn mở từ hôm nay trở đi của một lượt nằm viện, để xem trước khi hủy giúp hoặc sửa. */
export async function upcomingOrders(db: Db, params: { admissionId: number; now?: Date }): Promise<UpcomingOrder[]> {
  const now = params.now ?? new Date();
  const [rules, orders] = await Promise.all([
    db.mealCutoff.findMany().then((rs) => new Map(rs.map((r) => [r.meal, r]))),
    db.mealOrder.findMany({
      where: { admissionId: params.admissionId, status: "OPEN", serviceDate: { gte: toServiceDate(vnToday(now)) } },
      include: { lines: { include: { dish: true } } },
      orderBy: [{ serviceDate: "asc" }, { meal: "asc" }],
    }),
  ]);
  return orders.map((o) => {
    const patient = o.lines.find((l) => l.kind === "PATIENT");
    const rule = rules.get(o.meal);
    return {
      orderId: o.id,
      version: o.version,
      serviceDate: formatServiceDate(o.serviceDate),
      meal: o.meal,
      patientDish: patient?.dish.name ?? "",
      patientDishId: patient?.dishId ?? 0,
      patientDishDiets: patient?.dish.diets ?? [],
      cutoffAt: rule ? cutoffInstant(o.serviceDate, rule) : null,
      guests: o.lines.filter((l) => l.kind === "GUEST").reduce((s, l) => s + l.quantity, 0),
      locked: rule ? isPastCutoff(o.serviceDate, rule, now) : true,
      needsReview: o.needsReview,
    };
  });
}

export async function changeDiet(
  db: Db,
  params: { admissionId: number; dietCode: string; now?: Date; actor: Actor },
): Promise<{ flagged: number[] | null }> {
  const now = params.now ?? new Date();
  return db.$transaction(async (tx) => {
    const admission = await tx.admission.findUnique({ where: { id: params.admissionId } });
    if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
    if (admission.dischargedAt) throw new OrderError("ADMISSION_CLOSED", "Bệnh nhân đã ra viện");
    // Chọn lại đúng chế độ đang có: không đánh dấu phiếu nào.
    if (admission.dietCode === params.dietCode) return { flagged: null };
    const diet = await tx.dietCode.findUnique({ where: { code: params.dietCode } });
    if (!diet) throw new OrderError("DIET_NOT_FOUND", "Không có chế độ ăn này");
    await tx.admission.update({ where: { id: admission.id }, data: { dietCode: params.dietCode } });
    const room = await tx.room.findUniqueOrThrow({ where: { id: admission.roomId }, select: { code: true } });
    await audit(tx, await whoIs(tx, params.actor), {
      category: "ADMISSION",
      action: "CHANGE_DIET",
      summary: `Đổi chế độ ăn của ${admission.label} từ ${admission.dietCode} sang ${params.dietCode}`,
      subject: admission.label,
      roomCode: room.code,
      admissionId: admission.id,
      before: { dietCode: admission.dietCode },
      after: { dietCode: params.dietCode },
    });

    const rules = new Map((await tx.mealCutoff.findMany()).map((r) => [r.meal, r]));
    const orders = await tx.mealOrder.findMany({ where: { admissionId: admission.id, status: "OPEN" } });
    const flagged: number[] = [];
    for (const order of orders) {
      const rule = rules.get(order.meal);
      if (!rule || isPastCutoff(order.serviceDate, rule, now)) continue;
      await tx.mealOrder.update({ where: { id: order.id }, data: { needsReview: true } });
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          action: "FLAG_DIET_CHANGE",
          channel: params.actor.channel,
          actorId: params.actor.userId,
          reason: `Đổi chế độ ăn sang ${params.dietCode}`,
        },
      });
      flagged.push(order.id);
    }
    return { flagged };
  });
}

/** Danh sách phòng chưa có phiếu cho một bữa, để PVP lên tận phòng hỏi. */
export async function roomsWithoutOrder(db: Db, params: { serviceDate: string; meal: Meal }) {
  const serviceDate = toServiceDate(params.serviceDate);
  const admissions = await db.admission.findMany({
    where: {
      dischargedAt: null,
      orders: { none: { serviceDate, meal: params.meal, status: "OPEN" } },
    },
    include: { room: { include: { department: true } } },
    orderBy: { room: { code: "asc" } },
  });
  return admissions.map((a) => ({
    admissionId: a.id,
    label: a.label,
    roomCode: a.room.code,
    department: a.room.department.name,
  }));
}

/** Tổng hợp cho bảng điều phối của bếp: số suất theo món, tách bệnh nhân và khách. */
export async function kitchenSummary(db: Db, params: { serviceDate: string; meal: Meal }) {
  const serviceDate = toServiceDate(params.serviceDate);
  const [openAdmissions, orders] = await Promise.all([
    db.admission.count({ where: { dischargedAt: null } }),
    db.mealOrder.findMany({
      where: { serviceDate, meal: params.meal, status: "OPEN" },
      include: { lines: { include: { dish: true } } },
    }),
  ]);

  const byDish = new Map<number, { dishId: number; dishName: string; patient: number; guest: number }>();
  for (const order of orders) {
    for (const line of order.lines) {
      const row = byDish.get(line.dishId) ?? { dishId: line.dishId, dishName: line.dish.name, patient: 0, guest: 0 };
      if (line.kind === "PATIENT") row.patient += line.quantity;
      else row.guest += line.quantity;
      byDish.set(line.dishId, row);
    }
  }
  const dishes = [...byDish.values()].sort((a, b) => a.dishName.localeCompare(b.dishName, "vi"));
  return {
    serviceDate: formatServiceDate(serviceDate),
    meal: params.meal,
    roomsOrdered: orders.length,
    openAdmissions,
    totalPatient: dishes.reduce((s, d) => s + d.patient, 0),
    totalGuest: dishes.reduce((s, d) => s + d.guest, 0),
    dishes,
  };
}

/**
 * Bệnh nhân quét QR phòng rồi nhập mã 4 số.
 * Sai MAX_CODE_ATTEMPTS lần liên tiếp thì khóa LOCK_MINUTES phút.
 * Nhập đúng thì xóa hết số lần sai cũ. Lần sai cách lần sai trước hơn LOCK_MINUTES phút cũng đếm lại từ 1.
 */
export async function verifyRoomAccess(db: Db, params: { qrToken: string; code: string; now?: Date }) {
  const now = params.now ?? new Date();
  const room = await db.room.findUnique({ where: { qrToken: params.qrToken } });
  if (!room) throw new OrderError("ROOM_NOT_FOUND", "Mã QR không hợp lệ");
  const admission = await db.admission.findFirst({ where: { roomId: room.id, dischargedAt: null } });
  if (!admission) throw new OrderError("NO_OPEN_ADMISSION", "Phòng hiện chưa có bệnh nhân");

  // Giữ chỗ một lần thử TRƯỚC khi so mã, ghi có điều kiện theo đúng giá trị vừa đọc: gửi dồn dập cùng lúc cũng không quá
  // MAX_CODE_ATTEMPTS lần thử. Lần cuối khóa luôn; mã đúng thì mở lại ở dưới.
  let seen = admission;
  let attempts: number;
  for (;;) {
    if (seen.dischargedAt) throw new OrderError("NO_OPEN_ADMISSION", "Phòng hiện chưa có bệnh nhân");
    if (seen.lockedUntil && seen.lockedUntil > now) {
      throw new OrderError("LOCKED", "Nhập sai quá nhiều lần, vui lòng thử lại sau", { until: seen.lockedUntil });
    }
    const recent = !!seen.lastFailedAt && now.getTime() - seen.lastFailedAt.getTime() < LOCK_MINUTES * 60 * 1000;
    attempts = (recent ? seen.failedAttempts : 0) + 1;
    const { count } = await db.admission.updateMany({
      where: { id: seen.id, failedAttempts: seen.failedAttempts, lastFailedAt: seen.lastFailedAt, lockedUntil: seen.lockedUntil },
      data:
        attempts >= MAX_CODE_ATTEMPTS
          ? { failedAttempts: 0, lastFailedAt: null, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60 * 1000) }
          : { failedAttempts: attempts, lastFailedAt: now },
    });
    if (count) break;
    seen = await db.admission.findUniqueOrThrow({ where: { id: admission.id } });
  }

  const a = Buffer.from(params.code.padEnd(8));
  const b = Buffer.from(seen.verifyCode.padEnd(8));
  const ok = a.length === b.length && timingSafeEqual(a, b);
  if (!ok) {
    const lock = attempts >= MAX_CODE_ATTEMPTS;
    throw new OrderError(lock ? "LOCKED" : "WRONG_CODE", lock ? "Nhập sai quá nhiều lần, vui lòng thử lại sau" : "Mã không đúng", {
      remaining: lock ? 0 : MAX_CODE_ATTEMPTS - attempts,
    });
  }

  // Luôn ghi lại (không dựa vào bản đọc ở trên), để lần sai của máy khác chen giữa cũng bị xóa.
  await db.$transaction([db.admission.update({ where: { id: admission.id }, data: { failedAttempts: 0, lastFailedAt: null, lockedUntil: null } })]);
  return { admissionId: admission.id, label: admission.label, roomCode: room.code, dietCode: admission.dietCode };
}
