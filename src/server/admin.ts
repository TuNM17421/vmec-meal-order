// Quản trị: tài khoản nhân viên (AD01), khoa và phòng (AD02), cấu hình bữa và danh mục (AD03).
// Không phụ thuộc Next.js để kiểm thử được.

import { randomBytes, randomInt } from "node:crypto";
import type { Meal, PrismaClient, StaffRole } from "@prisma/client";
import { z } from "zod";
import { OrderError } from "./errors";
import { MEAL_SERVE_END, MEAL_SERVE_TIME } from "./feedback";
import { MEALS, USUAL_MAX_DISHES } from "./menu";
import { hashPassword } from "./password";
import { addDays, cutoffInstant, formatServiceDate, toServiceDate, vnInstant, vnToday } from "./time";

type Db = PrismaClient;

export const ROLE_LABEL: Record<StaffRole, string> = {
  NURSE: "Điều dưỡng",
  PVP: "Phục vụ phòng",
  KITCHEN: "Bếp",
  ADMIN: "Quản trị",
};

// ---------------------------------------------------------------- tài khoản (AD01)

/** Mật khẩu tạm 10 ký tự, bỏ các ký tự dễ nhầm (0/O, 1/l/I). Chỉ hiện một lần cho quản trị. */
export function tempPassword(): string {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  return Array.from({ length: 10 }, () => chars[randomInt(chars.length)]).join("");
}

export async function listStaff(db: Db, params: { now?: Date } = {}) {
  const now = params.now ?? new Date();
  const users = await db.staffUser.findMany({
    orderBy: [{ role: "asc" }, { username: "asc" }],
    include: { sessions: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } } },
  });
  return users.map((u) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    active: u.active,
    lockedUntil: u.lockedUntil && u.lockedUntil > now ? u.lockedUntil : null,
    lastLoginAt: u.sessions[0]?.createdAt ?? null,
  }));
}

const roleSchema = z.enum(["NURSE", "PVP", "KITCHEN", "ADMIN"]);
const staffSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,32}$/, "Tên đăng nhập 3 đến 32 ký tự: chữ thường không dấu, số, dấu chấm, gạch"),
  displayName: z.string().trim().min(2, "Nhập tên hiển thị").max(40),
  role: roleSchema,
});

export async function createStaff(db: Db, raw: z.input<typeof staffSchema>) {
  const input = staffSchema.parse(raw);
  if (await db.staffUser.findUnique({ where: { username: input.username } })) {
    throw new OrderError("USERNAME_TAKEN", `Đã có tài khoản ${input.username}`);
  }
  const password = tempPassword();
  const staff = await db.staffUser.create({ data: { ...input, passwordHash: hashPassword(password) } });
  return { staff, password };
}

async function getStaff(db: Db, id: number) {
  const s = await db.staffUser.findUnique({ where: { id } });
  if (!s) throw new OrderError("STAFF_NOT_FOUND", "Không tìm thấy tài khoản");
  return s;
}

export async function updateStaff(
  db: Db,
  params: { id: number; displayName: string; role: StaffRole; actorId: number },
) {
  const s = await getStaff(db, params.id);
  const input = staffSchema.pick({ displayName: true, role: true }).parse(params);
  if (s.id === params.actorId && input.role !== s.role) {
    throw new OrderError("CANNOT_CHANGE_SELF", "Không tự đổi vai trò của chính mình");
  }
  return db.staffUser.update({ where: { id: s.id }, data: input });
}

export async function unlockStaff(db: Db, params: { id: number }) {
  await getStaff(db, params.id);
  return db.staffUser.update({ where: { id: params.id }, data: { failedAttempts: 0, lockedUntil: null } });
}

/** Đặt lại mật khẩu: trả về mật khẩu tạm, đăng xuất mọi phiên đang mở của người đó. */
export async function resetStaffPassword(db: Db, params: { id: number }) {
  await getStaff(db, params.id);
  const password = tempPassword();
  await db.$transaction([
    db.staffUser.update({
      where: { id: params.id },
      data: { passwordHash: hashPassword(password), failedAttempts: 0, lockedUntil: null },
    }),
    db.staffSession.deleteMany({ where: { staffId: params.id } }),
  ]);
  return { password };
}

/** Khóa (nghỉ việc, mất máy) hoặc mở lại tài khoản. Khóa thì đăng xuất ngay mọi phiên. */
export async function setStaffActive(db: Db, params: { id: number; active: boolean; actorId: number }) {
  await getStaff(db, params.id);
  if (params.id === params.actorId && !params.active) {
    throw new OrderError("CANNOT_CHANGE_SELF", "Không tự khóa tài khoản của chính mình");
  }
  if (!params.active) {
    const admins = await db.staffUser.count({ where: { role: "ADMIN", active: true, id: { not: params.id } } });
    const target = await getStaff(db, params.id);
    if (target.role === "ADMIN" && admins === 0) {
      throw new OrderError("CANNOT_CHANGE_SELF", "Phải còn ít nhất một tài khoản quản trị");
    }
  }
  await db.$transaction([
    db.staffUser.update({ where: { id: params.id }, data: { active: params.active, failedAttempts: 0, lockedUntil: null } }),
    ...(params.active ? [] : [db.staffSession.deleteMany({ where: { staffId: params.id } })]),
  ]);
}

// ---------------------------------------------------------------- khoa, phòng (AD02)

export async function listDepartments(db: Db) {
  return db.department.findMany({ orderBy: { id: "asc" }, include: { _count: { select: { rooms: true } } } });
}

export async function listRooms(db: Db, params: { departmentId: number }) {
  const rooms = await db.room.findMany({
    where: { departmentId: params.departmentId },
    orderBy: { code: "asc" },
    include: { admissions: { where: { dischargedAt: null }, select: { id: true } } },
  });
  return rooms.map((r) => ({ id: r.id, code: r.code, tier: r.tier, occupied: r.admissions.length > 0, qrPrintedAt: r.qrPrintedAt }));
}

const roomSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9.-]{2,12}$/, "Số phòng 2 đến 12 ký tự: chữ, số, dấu chấm, gạch ngang (vd. PH3B.12B)"),
  departmentId: z.number().int().positive(),
});

export async function addRoom(db: Db, raw: z.input<typeof roomSchema>) {
  const input = roomSchema.parse(raw);
  if (!(await db.department.findUnique({ where: { id: input.departmentId } }))) {
    throw new OrderError("DEPARTMENT_NOT_FOUND", "Không tìm thấy khoa");
  }
  if (await db.room.findUnique({ where: { code: input.code } })) {
    throw new OrderError("ROOM_EXISTS", `Đã có phòng ${input.code}`);
  }
  return db.room.create({ data: { ...input, qrToken: randomBytes(24).toString("base64url") } });
}

const departmentSchema = z.object({
  name: z.string().trim().min(2, "Nhập tên khoa").max(60),
  floor: z.number().int().min(0).max(99),
});

export async function addDepartment(db: Db, raw: z.input<typeof departmentSchema>) {
  const input = departmentSchema.parse(raw);
  if (await db.department.findUnique({ where: { name: input.name } })) {
    throw new OrderError("CODE_TAKEN", `Đã có khoa "${input.name}"`);
  }
  return db.department.create({ data: input });
}

/**
 * Đổi mã QR của phòng (tờ QR bị mất, bị chụp lan ra ngoài). Tờ cũ hết dùng được ngay,
 * phiên người nhà đang mở ở phòng này cũng hết hiệu lực; cần in tờ mới.
 */
export async function rotateRoomQr(db: Db, params: { roomId: number }) {
  const room = await db.room.findUnique({ where: { id: params.roomId } });
  if (!room) throw new OrderError("ROOM_NOT_FOUND", "Không tìm thấy phòng");
  return db.room.update({
    where: { id: room.id },
    data: { qrToken: randomBytes(24).toString("base64url"), qrPrintedAt: null },
  });
}

export async function markQrPrinted(db: Db, params: { roomIds: number[]; now?: Date }) {
  if (!params.roomIds.length) return { count: 0 };
  return db.room.updateMany({ where: { id: { in: params.roomIds } }, data: { qrPrintedAt: params.now ?? new Date() } });
}

// ---------------------------------------------------------------- cấu hình (AD03)

export type MealConfig = {
  meal: Meal;
  label: string;
  dayOffset: number;
  time: string;
  usualMax: number;
  serveTime: string;
  next: { dayOffset: number; time: string; from: string } | null;
};

/** Giờ chốt mới đã tới ngày áp dụng thì gộp vào giờ chốt hiện tại. */
async function foldDueCutoffs(db: Db, now: Date) {
  const today = toServiceDate(vnToday(now));
  const due = await db.mealCutoff.findMany({ where: { nextFrom: { lte: today } } });
  for (const r of due) {
    await db.mealCutoff.update({
      where: { meal: r.meal },
      data: { dayOffset: r.nextDayOffset!, time: r.nextTime!, nextDayOffset: null, nextTime: null, nextFrom: null },
    });
  }
}

export async function getMealConfig(db: Db, params: { now?: Date } = {}): Promise<MealConfig[]> {
  await foldDueCutoffs(db, params.now ?? new Date());
  const rules = new Map((await db.mealCutoff.findMany()).map((r) => [r.meal, r]));
  return MEALS.map(({ meal, label }) => {
    const r = rules.get(meal);
    return {
      meal,
      label,
      dayOffset: r?.dayOffset ?? 0,
      time: r?.time ?? "",
      usualMax: r?.usualMax ?? USUAL_MAX_DISHES[meal],
      serveTime: `${MEAL_SERVE_TIME[meal]}–${MEAL_SERVE_END[meal]}`,
      next:
        r?.nextFrom && r.nextTime != null && r.nextDayOffset != null
          ? { dayOffset: r.nextDayOffset, time: r.nextTime, from: formatServiceDate(r.nextFrom) }
          : null,
    };
  });
}

const mealConfigSchema = z.object({
  meal: z.enum(["SANG", "TRUA", "TOI"]),
  dayOffset: z.number().int().min(-1).max(0),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ dạng HH:MM"),
  usualMax: z.number().int().min(1, "Ít nhất 1 món").max(10, "Tối đa 10 món"),
});

/**
 * Lưu cấu hình bữa. Số món thường lệ áp dụng ngay. Giờ chốt mới áp dụng từ ngày phục vụ sớm nhất
 * mà cả giờ chốt cũ lẫn mới đều còn sau 24:00 hôm nay, để không bữa nào đang mở bị khóa sớm
 * hay mở lại sau khi bếp đã chốt.
 */
export async function saveMealConfig(db: Db, params: { meals: z.input<typeof mealConfigSchema>[]; now?: Date }) {
  const now = params.now ?? new Date();
  const meals = z.array(mealConfigSchema).parse(params.meals);
  await foldDueCutoffs(db, now);
  const today = vnToday(now);
  const endOfToday = vnInstant(addDays(today, 1), "00:00");
  const changes: { meal: Meal; from: string | null }[] = [];
  for (const m of meals) {
    if (m.dayOffset === 0 && m.time >= MEAL_SERVE_TIME[m.meal]) {
      throw new OrderError("CONFIG_INVALID", `Giờ chốt bữa ${MEALS.find((x) => x.meal === m.meal)!.label.toLowerCase()} phải trước giờ phát ${MEAL_SERVE_TIME[m.meal]}`);
    }
    const rule = await db.mealCutoff.findUnique({ where: { meal: m.meal } });
    if (!rule) {
      await db.mealCutoff.create({ data: m });
      continue;
    }
    const same = rule.dayOffset === m.dayOffset && rule.time === m.time;
    const samePending = rule.nextFrom != null && rule.nextDayOffset === m.dayOffset && rule.nextTime === m.time;
    let next: { nextDayOffset: number | null; nextTime: string | null; nextFrom: Date | null } | undefined;
    if (same && rule.nextFrom) {
      next = { nextDayOffset: null, nextTime: null, nextFrom: null };
      changes.push({ meal: m.meal, from: null });
    } else if (!same && !samePending) {
      let d = addDays(today, 1);
      const newRule = { meal: m.meal, dayOffset: m.dayOffset, time: m.time };
      while (cutoffInstant(toServiceDate(d), rule) < endOfToday || cutoffInstant(toServiceDate(d), newRule) < endOfToday) {
        d = addDays(d, 1);
      }
      next = { nextDayOffset: m.dayOffset, nextTime: m.time, nextFrom: toServiceDate(d) };
      changes.push({ meal: m.meal, from: d });
    }
    await db.mealCutoff.update({ where: { meal: m.meal }, data: { usualMax: m.usualMax, ...next } });
  }
  return { changes };
}

/** "Ăn mềm" -> "AN_MEM": mã viết tắt không dấu, dùng làm khóa trong cơ sở dữ liệu. */
export function codeFromLabel(label: string): string {
  return label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "D")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
}

const labelSchema = z.string().trim().min(2, "Nhập tên").max(40);

export async function listCatalogs(db: Db) {
  const [diets, tags, usage] = await Promise.all([
    db.dietCode.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { admissions: { where: { dischargedAt: null } } } } } }),
    db.restrictionTag.findMany({ orderBy: { label: "asc" } }),
    db.admission.findMany({ where: { dischargedAt: null }, select: { restrictions: true } }),
  ]);
  const tagUse = new Map<string, number>();
  for (const a of usage) for (const t of a.restrictions) tagUse.set(t, (tagUse.get(t) ?? 0) + 1);
  return {
    diets: diets.map((d) => ({ code: d.code, name: d.name, inUse: d._count.admissions })),
    tags: tags.map((t) => ({ code: t.code, label: t.label, inUse: tagUse.get(t.code) ?? 0 })),
  };
}

/** Thêm chế độ ăn (code rỗng) hoặc đổi tên chế độ đã có. Mã không đổi vì phiếu cũ và món ăn đang dùng. */
export async function saveDiet(db: Db, params: { code?: string; name: string }) {
  const name = labelSchema.parse(params.name);
  if (params.code) {
    if (!(await db.dietCode.findUnique({ where: { code: params.code } }))) throw new OrderError("DIET_NOT_FOUND", "Không tìm thấy chế độ ăn");
    return db.dietCode.update({ where: { code: params.code }, data: { name } });
  }
  const code = codeFromLabel(name);
  if (!code || (await db.dietCode.findUnique({ where: { code } }))) throw new OrderError("CODE_TAKEN", `Đã có chế độ ăn mã ${code}`);
  return db.dietCode.create({ data: { code, name } });
}

export async function saveTag(db: Db, params: { code?: string; label: string }) {
  const label = labelSchema.parse(params.label);
  if (params.code) {
    if (!(await db.restrictionTag.findUnique({ where: { code: params.code } }))) throw new OrderError("INVALID_TAG", "Không tìm thấy mục kiêng khem");
    return db.restrictionTag.update({ where: { code: params.code }, data: { label } });
  }
  const code = codeFromLabel(label);
  if (!code || (await db.restrictionTag.findUnique({ where: { code } }))) throw new OrderError("CODE_TAKEN", `Đã có mục kiêng khem mã ${code}`);
  return db.restrictionTag.create({ data: { code, label } });
}
