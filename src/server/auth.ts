// Đăng nhập nhân viên. Không phụ thuộc Next.js để kiểm thử được; phần cookie nằm ở session.ts.
//  - Cookie chỉ chứa token ngẫu nhiên 32 byte; cơ sở dữ liệu lưu SHA-256 của token.
//  - Sai mật khẩu 5 lần thì khóa tài khoản 15 phút.

import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient, StaffRole } from "@prisma/client";
import { OrderError } from "./errors";
import { hashPassword, hashPasswordAsync, passwordProblem, verifyPassword } from "./password";
import { auditOp, whoIs } from "./audit";

type Db = PrismaClient;

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_LOCK_MINUTES = 15;
export const SESSION_HOURS = 12;

export type Staff = { id: number; username: string; displayName: string; role: StaffRole; mustChangePassword?: boolean };

// Dùng khi không có tài khoản, để thời gian trả lời như nhau và không lộ tên đăng nhập nào tồn tại.
const DUMMY_HASH = hashPassword(randomBytes(16).toString("hex"));

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

type Reserved = { ok: true; attempt: number; lockedUntil: Date | null } | { ok: false; lockedUntil: Date };

/**
 * Giữ chỗ một lần thử TRƯỚC khi so mật khẩu. Đọc rồi ghi có điều kiện (so với đúng giá trị vừa đọc): nhiều yêu cầu cùng lúc
 * thì mỗi lần chỉ một yêu cầu ghi được, các yêu cầu khác đọc lại, nên không bao giờ quá MAX_LOGIN_ATTEMPTS lần thử.
 * Lần thứ 5 khóa luôn; mật khẩu đúng thì người gọi mở khóa.
 */
async function reserveAttempt(db: Db, staffId: number, now: Date): Promise<Reserved> {
  for (;;) {
    const u = await db.staffUser.findUniqueOrThrow({ where: { id: staffId }, select: { failedAttempts: true, lockedUntil: true } });
    if (u.lockedUntil && u.lockedUntil > now) return { ok: false, lockedUntil: u.lockedUntil };
    const attempt = u.failedAttempts + 1;
    const lockedUntil = attempt >= MAX_LOGIN_ATTEMPTS ? new Date(now.getTime() + LOGIN_LOCK_MINUTES * 60_000) : null;
    const { count } = await db.staffUser.updateMany({
      where: { id: staffId, failedAttempts: u.failedAttempts, lockedUntil: u.lockedUntil },
      data: { failedAttempts: lockedUntil ? 0 : attempt, lockedUntil },
    });
    if (count) return { ok: true, attempt, lockedUntil };
  }
}

/** Chưa so được mật khẩu (máy chủ bận): trả lại đúng lần vừa giữ, nếu chưa ai thay đổi sau đó. */
async function releaseAttempt(db: Db, staffId: number, r: Extract<Reserved, { ok: true }>) {
  await db.staffUser.updateMany({
    where: { id: staffId, failedAttempts: r.lockedUntil ? 0 : r.attempt, lockedUntil: r.lockedUntil },
    data: { failedAttempts: r.attempt - 1, lockedUntil: null },
  });
}

function locked(until: Date) {
  return new OrderError("LOGIN_LOCKED", `Tạm khóa ${LOGIN_LOCK_MINUTES} phút vì nhập sai nhiều lần`, { lockedUntil: until.toISOString() });
}

function auditWrong(db: Db, username: string, r: Extract<Reserved, { ok: true }>) {
  return auditOp(db, { id: null, name: null, role: "SYSTEM" }, {
    category: "LOGIN",
    action: r.lockedUntil ? "LOGIN_LOCKED" : "LOGIN_FAILED",
    subject: username,
    summary: r.lockedUntil ? `Sai mật khẩu ${MAX_LOGIN_ATTEMPTS} lần, tạm khóa ${username} ${LOGIN_LOCK_MINUTES} phút` : `Sai mật khẩu ${username} (lần ${r.attempt})`,
  });
}

export async function authenticate(
  db: Db,
  params: { username: string; password: string; now?: Date },
): Promise<Staff> {
  const now = params.now ?? new Date();
  const user = await db.staffUser.findUnique({ where: { username: params.username.trim().toLowerCase() } });
  const typed = params.username.trim().toLowerCase().slice(0, 40);
  if (!user || !user.active) {
    await verifyPassword(params.password, DUMMY_HASH);
    await db.auditLog.create({
      data: { actorRole: "SYSTEM", category: "LOGIN", action: "LOGIN_FAILED", subject: typed, summary: user ? `Đăng nhập tài khoản đã khóa: ${typed}` : `Đăng nhập sai, không có tài khoản "${typed}"` },
    });
    throw new OrderError("LOGIN_FAILED", "Sai tên đăng nhập hoặc mật khẩu");
  }
  const r = await reserveAttempt(db, user.id, now);
  if (!r.ok) throw locked(r.lockedUntil);
  let good: boolean;
  try {
    good = await verifyPassword(params.password, user.passwordHash);
  } catch (e) {
    await releaseAttempt(db, user.id, r);
    throw e;
  }
  if (!good) {
    await auditWrong(db, user.username, r);
    if (r.lockedUntil) throw locked(r.lockedUntil);
    // Từ lần sai thứ 3 báo số lần còn lại trước khi bị khóa.
    throw new OrderError("LOGIN_FAILED", "Sai tên đăng nhập hoặc mật khẩu", r.attempt >= 3 ? { remaining: MAX_LOGIN_ATTEMPTS - r.attempt } : undefined);
  }
  await db.staffUser.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null } });
  return { id: user.id, username: user.username, displayName: user.displayName, role: user.role, mustChangePassword: user.mustChangePassword };
}

export async function createSession(db: Db, params: { staffId: number; now?: Date; userAgent?: string | null }) {
  const now = params.now ?? new Date();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3600_000);
  // Dọn phiên hết hạn của chính người này cho bảng khỏi phình.
  await db.staffSession.deleteMany({ where: { staffId: params.staffId, expiresAt: { lte: now } } });
  // Mỗi lần tạo phiên là một lần đăng nhập (cột "Đăng nhập gần nhất" ở AD01; phiên có thể bị xóa khi đăng xuất).
  const who = await whoIs(db, { channel: "SYSTEM", userId: params.staffId });
  await db.$transaction([
    db.staffSession.create({ data: { tokenHash: hashToken(token), staffId: params.staffId, expiresAt, userAgent: params.userAgent?.slice(0, 300) || null } }),
    db.staffUser.update({ where: { id: params.staffId }, data: { lastLoginAt: now } }),
    auditOp(db, who, { category: "LOGIN", action: "LOGIN", subject: who.name?.match(/\(([^)]+)\)$/)?.[1] ?? null, summary: "Đăng nhập" }),
  ]);
  return { token, expiresAt };
}

export async function findSession(db: Db, params: { token: string; now?: Date }): Promise<Staff | null> {
  const now = params.now ?? new Date();
  const session = await db.staffSession.findUnique({
    where: { tokenHash: hashToken(params.token) },
    include: { staff: true },
  });
  if (!session || session.expiresAt <= now || !session.staff.active) return null;
  const s = session.staff;
  return { id: s.id, username: s.username, displayName: s.displayName, role: s.role, mustChangePassword: s.mustChangePassword };
}

export async function deleteSession(db: Db, params: { token: string }) {
  const s = await db.staffSession.findUnique({ where: { tokenHash: hashToken(params.token) }, select: { staffId: true } });
  if (!s) return;
  const who = await whoIs(db, { channel: "SYSTEM", userId: s.staffId });
  await db.$transaction([
    db.staffSession.deleteMany({ where: { tokenHash: hashToken(params.token) } }),
    auditOp(db, who, { category: "LOGIN", action: "LOGOUT", summary: "Đăng xuất" }),
  ]);
}

export { PASSWORD_MIN } from "./password";

/**
 * Nhân viên tự đổi mật khẩu (menu avatar). Phải nhập đúng mật khẩu đang dùng.
 * Đổi xong thì đăng xuất mọi máy khác, giữ phiên đang dùng để không phải đăng nhập lại.
 */
export async function changeOwnPassword(
  db: Db,
  params: { staffId: number; current: string; next: string; keepToken?: string; now?: Date },
) {
  const user = await db.staffUser.findUnique({ where: { id: params.staffId } });
  if (!user || !user.active) throw new OrderError("STAFF_NOT_FOUND", "Không tìm thấy tài khoản");
  // Người lấy được phiên cũng không dò được mật khẩu: dùng chung bộ đếm và khóa với đăng nhập.
  const r = await reserveAttempt(db, user.id, params.now ?? new Date());
  if (!r.ok) throw locked(r.lockedUntil);
  let good: boolean;
  try {
    good = await verifyPassword(params.current, user.passwordHash);
  } catch (e) {
    await releaseAttempt(db, user.id, r);
    throw e;
  }
  if (!good) {
    await auditWrong(db, user.username, r);
    if (r.lockedUntil) throw locked(r.lockedUntil);
    throw new OrderError("WRONG_PASSWORD", "Mật khẩu đang dùng chưa đúng");
  }
  await db.staffUser.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null } });
  const problem = passwordProblem(params.next, user.username);
  if (problem) throw new OrderError("PASSWORD_INVALID", problem);
  if (params.next === params.current) throw new OrderError("PASSWORD_INVALID", "Mật khẩu mới phải khác mật khẩu đang dùng");
  const keep = params.keepToken ? hashToken(params.keepToken) : undefined;
  const who = await whoIs(db, { channel: "SYSTEM", userId: user.id });
  const passwordHash = await hashPasswordAsync(params.next);
  await db.$transaction([
    auditOp(db, who, { category: "ACCOUNT", action: "PASSWORD_CHANGE", subject: user.username, summary: `${user.username} tự đổi mật khẩu, đăng xuất các máy khác` }),
    db.staffUser.update({ where: { id: user.id }, data: { passwordHash, failedAttempts: 0, lockedUntil: null, mustChangePassword: false } }),
    db.staffSession.deleteMany({ where: { staffId: user.id, ...(keep ? { tokenHash: { not: keep } } : {}) } }),
  ]);
}

/** Vai trò được vào từng khu. ADMIN vào được tất cả. */
export const AREA_ROLES = {
  kitchen: ["KITCHEN", "ADMIN"],
  nurse: ["NURSE", "ADMIN"],
  pvp: ["PVP", "ADMIN"],
  admin: ["ADMIN"],
  any: ["KITCHEN", "NURSE", "PVP", "ADMIN"],
} as const satisfies Record<string, readonly StaffRole[]>;

export type Area = keyof typeof AREA_ROLES;

export function canAccess(role: StaffRole, area: Area): boolean {
  return (AREA_ROLES[area] as readonly StaffRole[]).includes(role);
}
