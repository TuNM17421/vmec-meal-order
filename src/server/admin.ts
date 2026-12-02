// Quản trị: tài khoản nhân viên (AD01), khoa và phòng (AD02), cấu hình bữa và danh mục (AD03).
// Không phụ thuộc Next.js để kiểm thử được.

import { randomBytes, randomInt } from "node:crypto";
import type { Meal, Prisma, PrismaClient, StaffRole } from "@prisma/client";
import { z } from "zod";
import { OrderError } from "./errors";
import { audit, auditOp, changed, whoIs, type Actor, type AuditEntry } from "./audit";
import { MEAL_SERVE_END, MEAL_SERVE_TIME } from "./feedback";
import { MEALS, USUAL_MAX_DISHES } from "./menu";
import { hashPassword } from "./password";
import { addDays, cutoffInstant, formatServiceDate, labelDay, toServiceDate, vnInstant, vnToday } from "./time";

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
    include: { departments: { select: { departmentId: true }, orderBy: { departmentId: "asc" } } },
  });
  return users.map((u) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    fullName: u.fullName,
    employeeCode: u.employeeCode,
    phoneExt: u.phoneExt,
    departmentIds: u.departments.map((d) => d.departmentId),
    role: u.role,
    active: u.active,
    lockedUntil: u.lockedUntil && u.lockedUntil > now ? u.lockedUntil : null,
    lastLoginAt: u.lastLoginAt,
    mustChangePassword: u.mustChangePassword,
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

/** Ô bỏ trống thì lưu null. */
const optional = (inner: z.ZodString) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), inner.nullable().optional());

/** Phần hồ sơ quản trị sửa ở AD01: họ tên, mã nhân viên, khoa phụ trách. Đều không bắt buộc. */
const profileSchema = z.object({
  fullName: optional(z.string().trim().min(2, "Họ tên quá ngắn").max(60, "Họ tên tối đa 60 ký tự")),
  employeeCode: optional(
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9._-]{2,20}$/, "Mã nhân viên 2 đến 20 ký tự: chữ không dấu, số, dấu chấm, gạch"),
  ),
  departmentIds: z.array(z.number().int().positive()).max(50).optional(),
});
type ProfileInput = z.input<typeof profileSchema>;

/** Số máy lẻ: nhân viên tự sửa ở màn Hồ sơ. */
export const phoneExtSchema = optional(z.string().trim().regex(/^[0-9 .+-]{2,20}$/, "Số máy lẻ chỉ gồm số, 2 đến 20 ký tự"));

async function checkProfile(db: Db, p: z.output<typeof profileSchema>, selfId?: number) {
  if (p.employeeCode) {
    const other = await db.staffUser.findUnique({ where: { employeeCode: p.employeeCode }, select: { id: true, username: true } });
    if (other && other.id !== selfId) {
      throw new OrderError("CODE_TAKEN", `Mã nhân viên ${p.employeeCode} đã dùng cho ${other.username}`, { field: "employeeCode" });
    }
  }
  if (p.departmentIds?.length) {
    const ids = [...new Set(p.departmentIds)];
    const found = await db.department.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw new OrderError("DEPARTMENT_NOT_FOUND", "Không tìm thấy khoa", { field: "departmentIds" });
    p.departmentIds = ids.sort((a, b) => a - b);
  }
}

/** Thao tác chính và dòng nhật ký trong cùng một giao dịch. */
async function logged<T>(db: Db, by: Actor | undefined, entry: AuditEntry, op: Prisma.PrismaPromise<T>): Promise<T> {
  const who = await whoIs(db, by);
  const [r] = await db.$transaction([op, auditOp(db, who, entry)]);
  return r;
}
const acct = (username: string) => ({ category: "ACCOUNT" as const, subject: username });
const ROLE_VI: Record<StaffRole, string> = { KITCHEN: "Bếp", PVP: "Phục vụ phòng", NURSE: "Điều dưỡng", ADMIN: "Quản trị" };

export async function createStaff(db: Db, raw: z.input<typeof staffSchema> & ProfileInput, by?: Actor) {
  const input = staffSchema.parse(raw);
  const prof = profileSchema.parse(raw);
  if (await db.staffUser.findUnique({ where: { username: input.username } })) {
    throw new OrderError("USERNAME_TAKEN", `Đã có tài khoản ${input.username}, chọn tên khác`, { field: "username" });
  }
  await checkProfile(db, prof);
  const { departmentIds, ...rest } = prof;
  const password = tempPassword();
  const staff = await logged(
    db,
    by,
    {
      ...acct(input.username),
      action: "STAFF_CREATE",
      summary: `Tạo tài khoản ${input.username} (${input.displayName}, ${ROLE_VI[input.role]})`,
      after: { displayName: input.displayName, role: input.role, ...rest, ...(departmentIds?.length ? { departmentIds } : {}) },
    },
    db.staffUser.create({
      data: {
        ...input,
        ...rest,
        passwordHash: hashPassword(password),
        mustChangePassword: true,
        ...(departmentIds?.length ? { departments: { create: departmentIds.map((departmentId) => ({ departmentId })) } } : {}),
      },
    }),
  );
  return { staff, password };
}

async function getStaff(db: Db, id: number) {
  const s = await db.staffUser.findUnique({ where: { id } });
  if (!s) throw new OrderError("STAFF_NOT_FOUND", "Không tìm thấy tài khoản");
  return s;
}

export async function updateStaff(
  db: Db,
  params: { id: number; displayName: string; role: StaffRole; actorId: number; by?: Actor } & ProfileInput,
) {
  const s = await db.staffUser.findUnique({ where: { id: params.id }, include: { departments: { select: { departmentId: true } } } });
  if (!s) throw new OrderError("STAFF_NOT_FOUND", "Không tìm thấy tài khoản");
  const input = staffSchema.pick({ displayName: true, role: true }).parse(params);
  const prof = profileSchema.parse(params);
  if (s.id === params.actorId && input.role !== s.role) {
    throw new OrderError("CANNOT_CHANGE_SELF", "Không tự đổi vai trò của chính mình");
  }
  await checkProfile(db, prof, s.id);
  const oldDepts = s.departments.map((d) => d.departmentId).sort((a, b) => a - b);
  // Trường không gửi lên thì giữ nguyên.
  const next = {
    displayName: input.displayName,
    role: input.role,
    fullName: prof.fullName === undefined ? s.fullName : prof.fullName,
    employeeCode: prof.employeeCode === undefined ? s.employeeCode : prof.employeeCode,
    departmentIds: prof.departmentIds ?? oldDepts,
  };
  const { before, after, any } = changed({ displayName: s.displayName, role: s.role, fullName: s.fullName, employeeCode: s.employeeCode, departmentIds: oldDepts }, next);
  if (!any) return s;
  const diff = after as Record<string, unknown>;
  const parts = [
    ...(input.role !== s.role ? [`vai trò ${ROLE_VI[s.role]} → ${ROLE_VI[input.role]}`] : []),
    ...(input.displayName !== s.displayName ? [`tên "${s.displayName}" → "${input.displayName}"`] : []),
    ...("fullName" in diff ? ["họ tên"] : []),
    ...("employeeCode" in diff ? ["mã nhân viên"] : []),
    ...("departmentIds" in diff ? ["khoa phụ trách"] : []),
  ];
  const who = await whoIs(db, params.by ?? { channel: "SYSTEM", userId: params.actorId });
  const deptsChanged = "departmentIds" in diff;
  const [r] = await db.$transaction([
    db.staffUser.update({
      where: { id: s.id },
      data: { displayName: next.displayName, role: next.role, fullName: next.fullName, employeeCode: next.employeeCode },
    }),
    auditOp(db, who, { ...acct(s.username), action: "STAFF_UPDATE", summary: `Cập nhật tài khoản ${s.username}: ${parts.join("; ")}`, before, after }),
    ...(deptsChanged
      ? [
          db.staffDepartment.deleteMany({ where: { staffId: s.id } }),
          db.staffDepartment.createMany({ data: next.departmentIds.map((departmentId) => ({ staffId: s.id, departmentId })) }),
        ]
      : []),
  ]);
  return r;
}

export async function unlockStaff(db: Db, params: { id: number; by?: Actor }) {
  const s = await getStaff(db, params.id);
  return logged(
    db,
    params.by,
    { ...acct(s.username), action: "STAFF_UNLOCK", summary: `Mở khóa đăng nhập cho ${s.username}` },
    db.staffUser.update({ where: { id: params.id }, data: { failedAttempts: 0, lockedUntil: null } }),
  );
}

/** Đặt lại mật khẩu: trả về mật khẩu tạm, đăng xuất mọi phiên đang mở của người đó. */
export async function resetStaffPassword(db: Db, params: { id: number; by?: Actor }) {
  const { username } = await getStaff(db, params.id);
  const password = tempPassword();
  const who = await whoIs(db, params.by);
  await db.$transaction([
    auditOp(db, who, { ...acct(username), action: "STAFF_RESET_PASSWORD", summary: `Đặt lại mật khẩu cho ${username}, đăng xuất mọi phiên` }),
    db.staffUser.update({
      where: { id: params.id },
      data: { passwordHash: hashPassword(password), failedAttempts: 0, lockedUntil: null, mustChangePassword: true },
    }),
    db.staffSession.deleteMany({ where: { staffId: params.id } }),
  ]);
  return { password, username };
}

/** Khóa (nghỉ việc, mất máy) hoặc mở lại tài khoản. Khóa thì đăng xuất ngay mọi phiên. */
export async function setStaffActive(db: Db, params: { id: number; active: boolean; actorId: number; by?: Actor }) {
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
  const target = await getStaff(db, params.id);
  const who = await whoIs(db, params.by ?? { channel: "SYSTEM", userId: params.actorId });
  await db.$transaction([
    auditOp(db, who, {
      ...acct(target.username),
      action: params.active ? "STAFF_ACTIVATE" : "STAFF_DEACTIVATE",
      summary: params.active ? `Mở lại tài khoản ${target.username}` : `Khóa tài khoản ${target.username}, đăng xuất mọi phiên`,
    }),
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
  return rooms.map((r) => ({ id: r.id, code: r.code, tier: r.tier, active: r.active, occupied: r.admissions.length > 0, qrPrintedAt: r.qrPrintedAt }));
}

const roomSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9.-]{2,12}$/, "Số phòng 2 đến 12 ký tự: chữ, số, dấu chấm, gạch ngang (vd. PH3B.12B)"),
  departmentId: z.number().int().positive(),
  tier: z.enum(["THUONG", "VVIP", "TONG_THONG"]).default("THUONG"),
});

export async function addRoom(db: Db, raw: z.input<typeof roomSchema>, by?: Actor) {
  const input = roomSchema.parse(raw);
  if (!(await db.department.findUnique({ where: { id: input.departmentId } }))) {
    throw new OrderError("DEPARTMENT_NOT_FOUND", "Không tìm thấy khoa");
  }
  if (await db.room.findUnique({ where: { code: input.code } })) {
    throw new OrderError("ROOM_EXISTS", `Đã có phòng ${input.code}`, { field: "code" });
  }
  return logged(
    db,
    by,
    { category: "CONFIG", action: "ROOM_CREATE", subject: `Phòng ${input.code}`, roomCode: input.code, summary: `Thêm phòng ${input.code}`, after: { tier: input.tier, departmentId: input.departmentId } },
    db.room.create({ data: { ...input, qrToken: randomBytes(24).toString("base64url") } }),
  );
}

const departmentSchema = z.object({
  name: z.string().trim().min(2, "Nhập tên khoa").max(60),
  floor: z.number().int().min(0).max(99),
});

export async function addDepartment(db: Db, raw: z.input<typeof departmentSchema>, by?: Actor) {
  const input = departmentSchema.parse(raw);
  if (await db.department.findUnique({ where: { name: input.name } })) {
    throw new OrderError("CODE_TAKEN", `Đã có khoa "${input.name}"`, { field: "name" });
  }
  return logged(db, by, { category: "CONFIG", action: "DEPT_CREATE", subject: input.name, summary: `Thêm khoa "${input.name}", tầng ${input.floor}` }, db.department.create({ data: input }));
}

/** Sửa tên, tầng của khoa. */
export async function updateDepartment(db: Db, params: { id: number; by?: Actor } & z.input<typeof departmentSchema>) {
  const input = departmentSchema.parse(params);
  const dup = await db.department.findUnique({ where: { name: input.name } });
  if (dup && dup.id !== params.id) throw new OrderError("CODE_TAKEN", `Đã có khoa "${input.name}"`, { field: "name" });
  const old = await db.department.findUnique({ where: { id: params.id } });
  return logged(
    db,
    params.by,
    { category: "CONFIG", action: "DEPT_UPDATE", subject: input.name, summary: `Sửa khoa "${old?.name ?? input.name}"`, before: old ? { name: old.name, floor: old.floor } : null, after: input },
    db.department.update({ where: { id: params.id }, data: input }),
  );
}

/** Sửa số phòng, hạng phòng. Đổi số phòng không đổi mã QR (tờ đang dán vẫn dùng được, nhưng nên in lại vì tờ ghi số cũ). */
export async function updateRoom(db: Db, params: { id: number; code: string; tier: string; by?: Actor }) {
  const input = roomSchema.omit({ departmentId: true }).parse(params);
  const room = await db.room.findUnique({ where: { id: params.id } });
  if (!room) throw new OrderError("ROOM_NOT_FOUND", "Không tìm thấy phòng");
  const dup = await db.room.findUnique({ where: { code: input.code } });
  if (dup && dup.id !== room.id) throw new OrderError("ROOM_EXISTS", `Đã có phòng ${input.code}`, { field: "code" });
  return logged(
    db,
    params.by,
    {
      category: "CONFIG",
      action: "ROOM_UPDATE",
      subject: `Phòng ${input.code}`,
      roomCode: input.code,
      summary: `Sửa phòng ${room.code}${input.code !== room.code ? ` thành ${input.code}` : ""}`,
      before: { code: room.code, tier: room.tier },
      after: { code: input.code, tier: input.tier },
    },
    db.room.update({
      where: { id: room.id },
      // Số phòng in trên tờ QR: đổi số thì nhắc in lại.
      data: { ...input, ...(input.code !== room.code ? { qrPrintedAt: null } : {}) },
    }),
  );
}

/** Ngừng dùng phòng đang trống (ẩn khỏi danh sách nhận bệnh nhân, giữ phiếu cũ) hoặc dùng lại. */
export async function setRoomActive(db: Db, params: { id: number; active: boolean; by?: Actor }) {
  const room = await db.room.findUnique({ where: { id: params.id }, include: { admissions: { where: { dischargedAt: null }, select: { id: true } } } });
  if (!room) throw new OrderError("ROOM_NOT_FOUND", "Không tìm thấy phòng");
  if (!params.active && room.admissions.length) throw new OrderError("ROOM_OCCUPIED", `Phòng ${room.code} đang có bệnh nhân, chưa ngừng dùng được`);
  return logged(
    db,
    params.by,
    { category: "CONFIG", action: params.active ? "ROOM_ACTIVATE" : "ROOM_DEACTIVATE", subject: `Phòng ${room.code}`, roomCode: room.code, summary: params.active ? `Dùng lại phòng ${room.code}` : `Ngừng dùng phòng ${room.code}` },
    db.room.update({ where: { id: room.id }, data: { active: params.active } }),
  );
}

/**
 * Đổi mã QR của phòng (tờ QR bị mất, bị chụp lan ra ngoài). Tờ cũ hết dùng được ngay,
 * phiên người nhà đang mở ở phòng này cũng hết hiệu lực; cần in tờ mới.
 */
export async function rotateRoomQr(db: Db, params: { roomId: number; by?: Actor }) {
  const room = await db.room.findUnique({ where: { id: params.roomId } });
  if (!room) throw new OrderError("ROOM_NOT_FOUND", "Không tìm thấy phòng");
  return logged(
    db,
    params.by,
    { category: "CONFIG", action: "ROOM_ROTATE_QR", subject: `Phòng ${room.code}`, roomCode: room.code, summary: `Đổi mã QR phòng ${room.code}, tờ cũ hết dùng được` },
    db.room.update({
      where: { id: room.id },
      data: { qrToken: randomBytes(24).toString("base64url"), qrPrintedAt: null },
    }),
  );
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
  next: { dayOffset: number; time: string; from: string; fromLabel: string } | null;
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
          ? { dayOffset: r.nextDayOffset, time: r.nextTime, from: formatServiceDate(r.nextFrom), fromLabel: labelDay(formatServiceDate(r.nextFrom)) }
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
export async function saveMealConfig(db: Db, params: { meals: z.input<typeof mealConfigSchema>[]; now?: Date; by?: Actor }) {
  const now = params.now ?? new Date();
  const meals = z.array(mealConfigSchema).parse(params.meals);
  await foldDueCutoffs(db, now);
  const today = vnToday(now);
  const endOfToday = vnInstant(addDays(today, 1), "00:00");
  const changes: { meal: Meal; from: string | null }[] = [];
  const who = await whoIs(db, params.by);
  return db.$transaction(async (tx) => {
  const before = await tx.mealCutoff.findMany({ orderBy: { meal: "asc" } });
  for (const m of meals) {
    if (m.dayOffset === 0 && m.time >= MEAL_SERVE_TIME[m.meal]) {
      throw new OrderError("CONFIG_INVALID", `Giờ chốt bữa ${MEALS.find((x) => x.meal === m.meal)!.label.toLowerCase()} phải trước giờ phát ${MEAL_SERVE_TIME[m.meal]}`);
    }
    const rule = await tx.mealCutoff.findUnique({ where: { meal: m.meal } });
    if (!rule) {
      await tx.mealCutoff.create({ data: m });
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
    await tx.mealCutoff.update({ where: { meal: m.meal }, data: { usualMax: m.usualMax, ...next } });
  }
  const after = await tx.mealCutoff.findMany({ orderBy: { meal: "asc" } });
  const pick = (r: (typeof before)[number]) => ({ meal: r.meal, dayOffset: r.dayOffset, time: r.time, usualMax: r.usualMax, next: r.nextFrom ? `${r.nextDayOffset}|${r.nextTime} từ ${formatServiceDate(r.nextFrom)}` : null });
  if (JSON.stringify(before.map(pick)) !== JSON.stringify(after.map(pick))) {
    await audit(tx, who, {
      category: "CONFIG",
      action: "CUTOFF_UPDATE",
      summary: changes.length ? `Đổi giờ chốt: ${changes.map((c) => `bữa ${MEALS.find((x) => x.meal === c.meal)!.label.toLowerCase()} ${c.from ? `áp dụng từ ${c.from}` : "giữ như cũ"}`).join("; ")}` : "Sửa số món mỗi bữa",
      before: before.map(pick),
      after: after.map(pick),
    });
  }
  return { changes };
  });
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
    diets: diets.map((d) => ({ code: d.code, name: d.name, active: d.active, inUse: d._count.admissions })),
    tags: tags.map((t) => ({ code: t.code, label: t.label, active: t.active, patientSelectable: t.patientSelectable, inUse: tagUse.get(t.code) ?? 0 })),
  };
}

/** Thêm chế độ ăn (code rỗng) hoặc đổi tên chế độ đã có. Mã không đổi vì phiếu cũ và món ăn đang dùng. */
export async function saveDiet(db: Db, params: { code?: string; name: string; by?: Actor }) {
  const name = labelSchema.parse(params.name);
  if (params.code) {
    const old = await db.dietCode.findUnique({ where: { code: params.code } });
    if (!old) throw new OrderError("DIET_NOT_FOUND", "Không tìm thấy chế độ ăn");
    return logged(
      db,
      params.by,
      { category: "CONFIG", action: "DIET_UPDATE", subject: params.code, summary: `Đổi tên chế độ ăn ${params.code}: "${old.name}" → "${name}"`, before: { name: old.name }, after: { name } },
      db.dietCode.update({ where: { code: params.code }, data: { name } }),
    );
  }
  const code = codeFromLabel(name);
  if (!code || (await db.dietCode.findUnique({ where: { code } }))) throw new OrderError("CODE_TAKEN", `Đã có chế độ ăn mã ${code}`);
  return logged(db, params.by, { category: "CONFIG", action: "DIET_CREATE", subject: code, summary: `Thêm chế độ ăn "${name}" (${code})` }, db.dietCode.create({ data: { code, name } }));
}

export async function saveTag(db: Db, params: { code?: string; label: string; by?: Actor }) {
  const label = labelSchema.parse(params.label);
  if (params.code) {
    const old = await db.restrictionTag.findUnique({ where: { code: params.code } });
    if (!old) throw new OrderError("INVALID_TAG", "Không tìm thấy mục kiêng khem");
    return logged(
      db,
      params.by,
      { category: "CONFIG", action: "TAG_UPDATE", subject: params.code, summary: `Đổi tên mục kiêng ${params.code}: "${old.label}" → "${label}"`, before: { label: old.label }, after: { label } },
      db.restrictionTag.update({ where: { code: params.code }, data: { label } }),
    );
  }
  const code = codeFromLabel(label);
  if (!code || (await db.restrictionTag.findUnique({ where: { code } }))) throw new OrderError("CODE_TAKEN", `Đã có mục kiêng khem mã ${code}`);
  return logged(db, params.by, { category: "CONFIG", action: "TAG_CREATE", subject: code, summary: `Thêm mục kiêng "${label}" (${code})` }, db.restrictionTag.create({ data: { code, label } }));
}

/** Cho hay không cho người nhà tự chọn mục kiêng ở trang QR (BN-03: chỉ mục y tế, tôn giáo). */
export async function setTagPatientSelectable(db: Db, params: { code: string; value: boolean; by?: Actor }) {
  const t = await db.restrictionTag.findUnique({ where: { code: params.code } });
  if (!t) throw new OrderError("INVALID_TAG", "Không tìm thấy mục kiêng khem");
  if (t.patientSelectable === params.value) return t;
  return logged(
    db,
    params.by,
    {
      category: "CONFIG",
      action: "TAG_PATIENT_SELECTABLE",
      subject: t.code,
      summary: `${params.value ? "Cho" : "Không cho"} người nhà tự chọn mục kiêng "${t.label}"`,
      before: { patientSelectable: t.patientSelectable },
      after: { patientSelectable: params.value },
    },
    db.restrictionTag.update({ where: { code: t.code }, data: { patientSelectable: params.value } }),
  );
}

/** Ngừng dùng chế độ ăn hoặc mục kiêng khi không còn bệnh nhân nào dùng: ẩn khỏi lựa chọn mới, giữ dữ liệu cũ. */
export async function setCatalogActive(db: Db, params: { kind: "diet" | "tag"; code: string; active: boolean; by?: Actor }) {
  if (params.kind === "diet") {
    const d = await db.dietCode.findUnique({ where: { code: params.code } });
    if (!d) throw new OrderError("DIET_NOT_FOUND", "Không tìm thấy chế độ ăn");
    if (!params.active) {
      const n = await db.admission.count({ where: { dietCode: d.code, dischargedAt: null } });
      if (n) throw new OrderError("IN_USE", `Còn ${n} bệnh nhân đang dùng "${d.name}", chưa ngừng dùng được`);
    }
    return logged(
      db,
      params.by,
      { category: "CONFIG", action: params.active ? "DIET_ACTIVATE" : "DIET_DEACTIVATE", subject: d.code, summary: `${params.active ? "Dùng lại" : "Ngừng dùng"} chế độ ăn "${d.name}"` },
      db.dietCode.update({ where: { code: d.code }, data: { active: params.active } }),
    );
  }
  const t = await db.restrictionTag.findUnique({ where: { code: params.code } });
  if (!t) throw new OrderError("INVALID_TAG", "Không tìm thấy mục kiêng khem");
  if (!params.active) {
    const n = await db.admission.count({ where: { restrictions: { has: t.code }, dischargedAt: null } });
    if (n) throw new OrderError("IN_USE", `Còn ${n} bệnh nhân đang kiêng "${t.label}", chưa ngừng dùng được`);
  }
  return logged(
    db,
    params.by,
    { category: "CONFIG", action: params.active ? "TAG_ACTIVATE" : "TAG_DEACTIVATE", subject: t.code, summary: `${params.active ? "Dùng lại" : "Ngừng dùng"} mục kiêng "${t.label}"` },
    db.restrictionTag.update({ where: { code: t.code }, data: { active: params.active } }),
  );
}
