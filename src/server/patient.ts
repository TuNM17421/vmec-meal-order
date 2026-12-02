// Trang QR của người bệnh và người nhà (BN01–BN07).
// Người nhà quét QR dán ở phòng, nhập mã 4 số (mặc định 4 số cuối PID), rồi đặt món cho 3 bữa và suất khách.
// Phiên lưu trong bảng patient_session (cookie chỉ giữ token ngẫu nhiên). Phiên mất hiệu lực khi:
//  - điều dưỡng cấp mã mới (phiên tạo trước code_issued_at),
//  - người bệnh ra viện hoặc chuyển phòng (phiên gắn với phòng của mã QR),
//  - quá PATIENT_SESSION_DAYS ngày.

import { createHash, randomBytes } from "node:crypto";
import type { Meal, PrismaClient } from "@prisma/client";
import { isPidCode } from "./admissions";
import { checkSignature, purgeOldSignatures, type Signature } from "./signature";
import { OrderError } from "./errors";
import { MEALS } from "./menu";
import { admissionTrack, guestPrices, mealOptions, type MealOption } from "./options";
import { cancelUpcomingOrders, saveOrder, verifyRoomAccess, type OrderSnapshot } from "./orders";
import { addDays, cutoffInstant, formatServiceDate, isPastCutoff, toServiceDate, vnToday } from "./time";

type Db = PrismaClient;

export const PATIENT_SESSION_DAYS = 7;
/** Số ngày người nhà xem và đặt trước được, tính cả hôm nay. */
export const PATIENT_DAYS_AHEAD = 4;
export const PATIENT_COOKIE = "meal_bn";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

// ---------------------------------------------------------------- Phiên

/** Trạng thái phòng trước khi nhập mã: QR sai, phòng trống, đang khóa do nhập sai. */
export async function roomGate(db: Db, params: { qrToken: string; now?: Date }) {
  const now = params.now ?? new Date();
  const room = await db.room.findUnique({ where: { qrToken: params.qrToken } });
  if (!room) return { kind: "invalid" as const };
  const admission = await db.admission.findFirst({ where: { roomId: room.id, dischargedAt: null } });
  if (!admission) return { kind: "empty" as const, roomCode: room.code };
  if (admission.lockedUntil && admission.lockedUntil > now) {
    return { kind: "locked" as const, roomCode: room.code, lockedUntil: admission.lockedUntil };
  }
  return { kind: "code" as const, roomCode: room.code, pidCode: isPidCode(admission) };
}

/** Nhập đúng mã thì mở phiên mới. Sai mã: lỗi WRONG_CODE (còn N lần) hoặc LOCKED. */
export async function openPatientSession(db: Db, params: { qrToken: string; code: string; now?: Date }) {
  const now = params.now ?? new Date();
  if (!/^\d{4}$/.test(params.code)) throw new OrderError("WRONG_CODE", "Mã gồm 4 chữ số", { remaining: null });
  const access = await verifyRoomAccess(db, params);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + PATIENT_SESSION_DAYS * 24 * 3600 * 1000);
  // Dọn phiên cũ đã hết hạn của lượt nằm viện này cho bảng khỏi phình.
  await db.patientSession.deleteMany({ where: { admissionId: access.admissionId, expiresAt: { lt: now } } });
  await db.patientSession.create({ data: { tokenHash: hash(token), admissionId: access.admissionId, createdAt: now, expiresAt } });
  return { token, expiresAt, admissionId: access.admissionId };
}

export type PatientContext = {
  admissionId: number;
  label: string;
  roomCode: string;
  dietCode: string;
  dietName: string;
  restrictions: string[];
};

/** Phiên còn hiệu lực cho đúng phòng của mã QR, hoặc null (phải nhập lại mã). */
export async function findPatientSession(
  db: Db,
  params: { qrToken: string; token: string | undefined; now?: Date },
): Promise<PatientContext | null> {
  if (!params.token) return null;
  const now = params.now ?? new Date();
  const s = await db.patientSession.findUnique({
    where: { tokenHash: hash(params.token) },
    include: { admission: { include: { room: true, diet: true } } },
  });
  if (!s || s.expiresAt <= now) return null;
  const a = s.admission;
  if (a.dischargedAt || a.room.qrToken !== params.qrToken || s.createdAt < a.codeIssuedAt) return null;
  return {
    admissionId: a.id,
    label: a.label,
    roomCode: a.room.code,
    dietCode: a.dietCode,
    dietName: a.diet.name,
    restrictions: a.restrictions,
  };
}

export async function closePatientSession(db: Db, token: string | undefined) {
  if (token) await db.patientSession.deleteMany({ where: { tokenHash: hash(token) } });
}

// ---------------------------------------------------------------- Dữ liệu màn hình

export type PatientDish = {
  dishId: number;
  name: string;
  /** MAM: cả suất cơm (components = các thành phần); MON: một món. */
  kind: "MAM" | "MON";
  components: string[];
  /** Món gọi thay suất cơm hoặc món mặc định buổi sáng. */
  standing: boolean;
  photoVersion: number | null;
  /** Thẻ thành phần bếp gắn (suất cơm: gộp các món trong suất cơm); tagged = đã gắn thẻ. */
  traits: string[];
  tagged: boolean;
  /** Thẻ AI gợi ý, bếp chưa xác nhận: chỉ cảnh báo mức "có thể". */
  maybe: string[];
  /** Không hợp chế độ ăn của người bệnh: không chọn được cho suất bệnh nhân (vẫn đặt suất khách được). */
  unfit: boolean;
};

export type PatientMeal = {
  meal: Meal;
  label: string;
  cutoffAt: Date;
  locked: boolean;
  /** Lựa chọn cho suất bệnh nhân, theo thực đơn của khoa. */
  dishes: PatientDish[];
  /** Lựa chọn cho suất khách: luôn theo thực đơn Chung. */
  guestDishes: PatientDish[];
  /** Giá một suất khách của bữa. */
  guestPrice: number;
  order: {
    orderId: number;
    version: number;
    cancelled: boolean;
    needsReview: boolean;
    patient: { dishId: number; name: string; tags: string[]; choices: string[]; note: string | null } | null;
    guests: { dishId: number; name: string; quantity: number; price: number }[];
    guestTotal: number;
    updatedAt: Date;
  } | null;
};

function fitsDiet(diets: string[], dietCode: string) {
  return diets.length === 0 || diets.includes(dietCode);
}

/** Ba bữa của một ngày: thực đơn, phiếu (nếu có), giờ chốt. */
export async function patientDay(
  db: Db,
  params: { admissionId: number; dietCode: string; date: string; now?: Date },
): Promise<PatientMeal[]> {
  const now = params.now ?? new Date();
  const serviceDate = toServiceDate(params.date);
  const track = await admissionTrack(db, params.admissionId);
  const [rules, options, guestOptions, prices, orders] = await Promise.all([
    db.mealCutoff.findMany().then((rs) => new Map(rs.map((r) => [r.meal, r]))),
    mealOptions(db, { date: params.date, track }),
    track === "CHUNG" ? null : mealOptions(db, { date: params.date, track: "CHUNG" }),
    guestPrices(db),
    db.mealOrder.findMany({
      where: { admissionId: params.admissionId, serviceDate },
      include: { lines: { include: { dish: true } } },
    }),
  ]);
  const toDish = (o: MealOption, unfit: boolean): PatientDish => ({
    dishId: o.dishId,
    name: o.name,
    kind: o.kind,
    components: o.components,
    standing: o.standing,
    photoVersion: o.photoVersion,
    traits: o.traits,
    tagged: o.tagged,
    maybe: o.maybe,
    unfit,
  });
  return MEALS.map(({ meal, label }) => {
    const rule = rules.get(meal);
    if (!rule) throw new OrderError("NO_CUTOFF_CONFIG", `Chưa cấu hình giờ chốt cho bữa ${meal}`);
    const o = orders.find((x) => x.meal === meal);
    const p = o?.lines.find((l) => l.kind === "PATIENT");
    const price = prices[meal];
    const guests = (o?.lines ?? [])
      .filter((l) => l.kind === "GUEST")
      .map((l) => ({ dishId: l.dishId, name: l.dish.name, quantity: l.quantity, price }));
    return {
      meal,
      label,
      cutoffAt: cutoffInstant(serviceDate, rule),
      locked: isPastCutoff(serviceDate, rule, now),
      dishes: (options.get(meal) ?? []).map((x) => toDish(x, !fitsDiet(x.diets, params.dietCode))),
      guestDishes: ((guestOptions ?? options).get(meal) ?? []).map((x) => toDish(x, false)),
      guestPrice: price,
      order: o
        ? {
            orderId: o.id,
            version: o.version,
            cancelled: o.status === "CANCELLED",
            needsReview: o.needsReview,
            patient: p ? { dishId: p.dishId, name: p.dish.name, tags: p.tags, choices: p.choices, note: p.note } : null,
            guests,
            guestTotal: guests.reduce((s, g) => s + g.quantity * g.price, 0),
            updatedAt: o.updatedAt,
          }
        : null,
    };
  });
}

/** Các ngày hiện trên thanh chọn ngày: hôm nay và vài ngày tới, ngày bếp chưa đăng thực đơn thì tắt. */
export async function patientDays(db: Db, params: { now?: Date } = {}) {
  const today = vnToday(params.now);
  const dates = Array.from({ length: PATIENT_DAYS_AHEAD }, (_, i) => addDays(today, i));
  const counts = await db.menuItem.groupBy({
    by: ["serviceDate"],
    where: { serviceDate: { gte: toServiceDate(dates[0]), lte: toServiceDate(dates[dates.length - 1]) } },
    _count: true,
  });
  const has = new Set(counts.map((c) => formatServiceDate(c.serviceDate)));
  return dates.map((date) => ({ date, hasMenu: has.has(date) }));
}

// ---------------------------------------------------------------- Đặt, sửa, hủy

const QR = { channel: "QR" as const };

export type PatientOrderInput = {
  admissionId: number;
  serviceDate: string;
  meal: Meal;
  expectedVersion: number | null;
  patientDishId: number;
  tags: string[];
  /** Lựa chọn trong suất cơm (gạo lứt, sữa chua). */
  choices?: string[];
  note?: string;
  guests: { dishId: number; quantity: number }[];
  confirmLargeGuestCount?: boolean;
  /** Ký xác nhận khi phiếu có suất khách mới hoặc đổi suất khách (BN-03c). */
  signature?: Signature | null;
  now?: Date;
};

/**
 * Người nhà lưu phiếu một bữa. Thêm một kiểm tra so với saveOrder: món suất bệnh nhân phải hợp chế độ ăn
 * (điều dưỡng và PVP được chọn món khác khi cần, người nhà thì không).
 */
export async function patientSaveOrder(db: Db, input: PatientOrderInput): Promise<OrderSnapshot> {
  const admission = await db.admission.findUnique({ where: { id: input.admissionId } });
  if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
  // Màn hình chỉ mở PATIENT_DAYS_AHEAD ngày; gửi thẳng lên máy chủ cũng không vượt được.
  const today = vnToday(input.now ?? new Date());
  if (input.serviceDate < today || input.serviceDate > addDays(today, PATIENT_DAYS_AHEAD - 1)) {
    throw new OrderError("DISH_NOT_ON_MENU", `Chỉ đặt được trong ${PATIENT_DAYS_AHEAD} ngày, tính cả hôm nay`);
  }
  const dish = await db.dish.findUnique({ where: { id: input.patientDishId } });
  if (!dish) throw new OrderError("DISH_NOT_ON_MENU", "Món không có trong thực đơn");
  if (!fitsDiet(dish.diets, admission.dietCode)) {
    throw new OrderError("DISH_NOT_ON_MENU", `${dish.name} không hợp chế độ ăn của người bệnh, chọn món khác`);
  }
  // Người nhà chỉ tự thêm mục y tế, tôn giáo (BN-03); mục điều dưỡng đã ghi hoặc phiếu đã có thì giữ nguyên.
  const extra = input.tags.filter((c) => !admission.restrictions.includes(c));
  if (extra.length) {
    const [selectable, existing] = await Promise.all([
      db.restrictionTag.findMany({ where: { code: { in: extra }, patientSelectable: true, active: true }, select: { code: true } }),
      // Mục đã có trên phiếu của lượt nằm viện này (PVP, điều dưỡng ghi; "Đặt giống hôm nay" chép sang).
      db.orderLine.findMany({ where: { kind: "PATIENT", order: { admissionId: input.admissionId }, tags: { hasSome: extra } }, select: { tags: true } }),
    ]);
    const ok = new Set([...selectable.map((t) => t.code), ...existing.flatMap((l) => l.tags)]);
    const bad = extra.filter((c) => !ok.has(c));
    if (bad.length) throw new OrderError("INVALID_TAG", "Mục kiêng này do điều dưỡng ghi, người nhà báo điều dưỡng khoa", { tags: bad });
  }
  // Suất khách tính phí: người bệnh, người nhà tự đặt thì ký xác nhận khi thêm hoặc đổi suất khách.
  // Bớt hết suất khách, hay lưu lại mà suất khách không đổi, thì không cần ký lại.
  const guests = input.guests.filter((g) => g.quantity > 0);
  let signature: Signature | undefined;
  if (guests.length) {
    const prev = await db.orderLine.findMany({
      where: { kind: "GUEST", order: { admissionId: input.admissionId, serviceDate: toServiceDate(input.serviceDate), meal: input.meal, status: "OPEN" } },
      select: { dishId: true, quantity: true },
    });
    const key = (xs: { dishId: number; quantity: number }[]) => xs.map((g) => `${g.dishId}:${g.quantity}`).sort().join();
    if (key(prev) !== key(guests)) {
      if (!input.signature) throw new OrderError("SIGNATURE_REQUIRED", "Ký xác nhận suất khách trước khi đặt", { guestTotal: guests.reduce((s, g) => s + g.quantity, 0) });
      signature = checkSignature(input.signature);
    }
  }
  if (Math.random() < 0.02) void purgeOldSignatures(db).catch(() => undefined);
  return saveOrder(db, {
    signature,
    admissionId: input.admissionId,
    serviceDate: input.serviceDate,
    meal: input.meal,
    expectedVersion: input.expectedVersion,
    patient: { dishId: input.patientDishId, tags: input.tags, choices: input.choices ?? [], note: input.note || undefined },
    guests: input.guests.filter((g) => g.quantity > 0).map((g) => ({ dishId: g.dishId, quantity: g.quantity })),
    confirmLargeGuestCount: input.confirmLargeGuestCount ?? false,
    actor: QR,
    now: input.now,
  });
}

/**
 * "Đặt giống hôm nay": các bữa chưa đặt, chưa chốt của ngày `date` lấy lại món suất bệnh nhân (và lưu ý)
 * của cùng bữa hôm nay, nếu món đó có trong thực đơn ngày `date`. Suất khách không chép.
 */
export async function copyFromToday(
  db: Db,
  params: { admissionId: number; dietCode: string; date: string; meals?: Meal[]; now?: Date },
): Promise<{ copied: Meal[]; skipped: Meal[] }> {
  const now = params.now ?? new Date();
  const today = vnToday(now);
  if (params.date <= today) return { copied: [], skipped: [] };
  const [src, dst] = await Promise.all([
    patientDay(db, { ...params, date: today, now }),
    patientDay(db, { ...params, now }),
  ]);
  const copied: Meal[] = [];
  const skipped: Meal[] = [];
  for (const m of dst) {
    if (params.meals && !params.meals.includes(m.meal)) continue;
    if (m.locked || (m.order && !m.order.cancelled)) continue;
    const from = src.find((s) => s.meal === m.meal)?.order;
    const p = from && !from.cancelled ? from.patient : null;
    if (!p) continue;
    const ok = m.dishes.find((d) => d.dishId === p.dishId && !d.unfit);
    if (!ok) {
      skipped.push(m.meal);
      continue;
    }
    await patientSaveOrder(db, {
      admissionId: params.admissionId,
      serviceDate: params.date,
      meal: m.meal,
      expectedVersion: m.order?.version ?? null,
      patientDishId: p.dishId,
      tags: p.tags,
      choices: p.choices,
      note: p.note ?? undefined,
      guests: [],
      now,
    });
    copied.push(m.meal);
  }
  return { copied, skipped };
}

/** Bữa nào của hôm nay có thể "đặt giống" cho ngày `date` (để hiện nút và dòng tóm tắt). */
export function copyCandidates(today: PatientMeal[], target: PatientMeal[]) {
  return target
    .filter((m) => !m.locked && (!m.order || m.order.cancelled))
    .map((m) => {
      const p = today.find((t) => t.meal === m.meal)?.order;
      const dish = p && !p.cancelled ? p.patient : null;
      return dish && m.dishes.some((d) => d.dishId === dish.dishId && !d.unfit) ? { meal: m.meal, label: m.label, dish: dish.name } : null;
    })
    .filter((x): x is { meal: Meal; label: string; dish: string } => x !== null);
}

/** BN06: người bệnh tự hủy các bữa chưa chốt (thường khi sắp ra viện). Bữa đã chốt giữ nguyên, vẫn tính phí. */
export async function patientCancel(db: Db, params: { admissionId: number; orderIds: number[]; now?: Date }) {
  if (!params.orderIds.length) throw new OrderError("CANCEL_REASON_REQUIRED", "Chưa chọn bữa nào để hủy");
  return cancelUpcomingOrders(db, {
    admissionId: params.admissionId,
    orderIds: params.orderIds,
    reason: "Người bệnh tự hủy qua QR",
    now: params.now,
    actor: QR,
  });
}

/** Hoàn tác hủy: mở lại đúng phiếu đó với các món cũ, nếu bữa còn trước giờ chốt và món còn trong thực đơn. */
export async function patientUndoCancel(db: Db, params: { admissionId: number; orderId: number; now?: Date }) {
  const order = await db.mealOrder.findUnique({ where: { id: params.orderId }, include: { lines: true } });
  if (!order || order.admissionId !== params.admissionId) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy phiếu");
  if (order.status !== "CANCELLED") return;
  const p = order.lines.find((l) => l.kind === "PATIENT");
  if (!p) throw new OrderError("ADMISSION_NOT_FOUND", "Phiếu không có suất bệnh nhân");
  await saveOrder(db, {
    admissionId: order.admissionId,
    serviceDate: formatServiceDate(order.serviceDate),
    meal: order.meal,
    expectedVersion: order.version,
    patient: { dishId: p.dishId, tags: p.tags, choices: p.choices, note: p.note ?? undefined },
    guests: order.lines.filter((l) => l.kind === "GUEST").map((l) => ({ dishId: l.dishId, quantity: l.quantity, tags: l.tags })),
    confirmLargeGuestCount: true,
    actor: QR,
    now: params.now,
  });
}

/** Người sửa gần nhất của phiếu (cho màn xung đột BN05): "Phục vụ phòng", "Điều dưỡng"… */
export async function lastEditor(db: Db, orderId: number) {
  const e = await db.orderEvent.findFirst({ where: { orderId }, orderBy: { id: "desc" } });
  if (!e) return null;
  const who = { QR: "Người nhà", PVP: "Phục vụ phòng", NURSE: "Điều dưỡng", KITCHEN: "Bếp", SYSTEM: "Hệ thống" }[e.channel];
  return { who, at: e.createdAt };
}
