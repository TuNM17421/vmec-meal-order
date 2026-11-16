// Đăng nhập nhân viên. Không phụ thuộc Next.js để kiểm thử được; phần cookie nằm ở session.ts.
//  - Cookie chỉ chứa token ngẫu nhiên 32 byte; cơ sở dữ liệu lưu SHA-256 của token.
//  - Sai mật khẩu 5 lần thì khóa tài khoản 15 phút.

import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient, StaffRole } from "@prisma/client";
import { OrderError } from "./errors";
import { hashPassword, verifyPassword } from "./password";

type Db = PrismaClient;

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_LOCK_MINUTES = 15;
export const SESSION_HOURS = 12;

export type Staff = { id: number; username: string; displayName: string; role: StaffRole; mustChangePassword?: boolean };

// Dùng khi không có tài khoản, để thời gian trả lời như nhau và không lộ tên đăng nhập nào tồn tại.
const DUMMY_HASH = hashPassword(randomBytes(16).toString("hex"));

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function authenticate(
  db: Db,
  params: { username: string; password: string; now?: Date },
): Promise<Staff> {
  const now = params.now ?? new Date();
  const user = await db.staffUser.findUnique({ where: { username: params.username.trim().toLowerCase() } });
  if (!user || !user.active) {
    verifyPassword(params.password, DUMMY_HASH);
    throw new OrderError("LOGIN_FAILED", "Sai tên đăng nhập hoặc mật khẩu");
  }
  if (user.lockedUntil && user.lockedUntil > now) {
    throw new OrderError("LOGIN_LOCKED", `Tạm khóa ${LOGIN_LOCK_MINUTES} phút vì nhập sai nhiều lần`, {
      lockedUntil: user.lockedUntil.toISOString(),
    });
  }
  if (!verifyPassword(params.password, user.passwordHash)) {
    const attempts = user.failedAttempts + 1;
    const lock = attempts >= MAX_LOGIN_ATTEMPTS;
    const lockedUntil = new Date(now.getTime() + LOGIN_LOCK_MINUTES * 60_000);
    await db.staffUser.update({
      where: { id: user.id },
      data: lock ? { failedAttempts: 0, lockedUntil } : { failedAttempts: attempts },
    });
    if (lock) {
      throw new OrderError("LOGIN_LOCKED", `Tạm khóa ${LOGIN_LOCK_MINUTES} phút vì nhập sai nhiều lần`, {
        lockedUntil: lockedUntil.toISOString(),
      });
    }
    // Từ lần sai thứ 3 báo số lần còn lại trước khi bị khóa.
    const remaining = MAX_LOGIN_ATTEMPTS - attempts;
    throw new OrderError("LOGIN_FAILED", "Sai tên đăng nhập hoặc mật khẩu", attempts >= 3 ? { remaining } : undefined);
  }
  if (user.failedAttempts || user.lockedUntil) {
    await db.staffUser.update({ where: { id: user.id }, data: { failedAttempts: 0, lockedUntil: null } });
  }
  return { id: user.id, username: user.username, displayName: user.displayName, role: user.role, mustChangePassword: user.mustChangePassword };
}

export async function createSession(db: Db, params: { staffId: number; now?: Date }) {
  const now = params.now ?? new Date();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3600_000);
  // Dọn phiên hết hạn của chính người này cho bảng khỏi phình.
  await db.staffSession.deleteMany({ where: { staffId: params.staffId, expiresAt: { lte: now } } });
  await db.staffSession.create({ data: { tokenHash: hashToken(token), staffId: params.staffId, expiresAt } });
  // Mỗi lần tạo phiên là một lần đăng nhập (cột "Đăng nhập gần nhất" ở AD01; phiên có thể bị xóa khi đăng xuất).
  await db.staffUser.update({ where: { id: params.staffId }, data: { lastLoginAt: now } });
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
  await db.staffSession.deleteMany({ where: { tokenHash: hashToken(params.token) } });
}

export const PASSWORD_MIN = 8;

/**
 * Nhân viên tự đổi mật khẩu (menu avatar). Phải nhập đúng mật khẩu đang dùng.
 * Đổi xong thì đăng xuất mọi máy khác, giữ phiên đang dùng để không phải đăng nhập lại.
 */
export async function changeOwnPassword(
  db: Db,
  params: { staffId: number; current: string; next: string; keepToken?: string },
) {
  const user = await db.staffUser.findUnique({ where: { id: params.staffId } });
  if (!user || !user.active) throw new OrderError("STAFF_NOT_FOUND", "Không tìm thấy tài khoản");
  if (!verifyPassword(params.current, user.passwordHash)) throw new OrderError("WRONG_PASSWORD", "Mật khẩu đang dùng chưa đúng");
  if (params.next.length < PASSWORD_MIN) throw new OrderError("PASSWORD_INVALID", `Mật khẩu mới cần ít nhất ${PASSWORD_MIN} ký tự`);
  if (params.next === params.current) throw new OrderError("PASSWORD_INVALID", "Mật khẩu mới phải khác mật khẩu đang dùng");
  const keep = params.keepToken ? hashToken(params.keepToken) : undefined;
  await db.$transaction([
    db.staffUser.update({ where: { id: user.id }, data: { passwordHash: hashPassword(params.next), failedAttempts: 0, lockedUntil: null, mustChangePassword: false } }),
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
