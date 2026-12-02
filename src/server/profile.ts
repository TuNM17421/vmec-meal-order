// Hồ sơ của tôi: nhân viên xem thông tin tài khoản, tự sửa số máy lẻ, xem và đăng xuất các phiên đang mở,
// xem hoạt động gần đây của chính mình. Họ tên, mã nhân viên, vai trò, khoa phụ trách do quản trị sửa (admin.ts).
// Không phụ thuộc Next.js để kiểm thử được.

import type { PrismaClient } from "@prisma/client";
import { auditOp, whoIs } from "./audit";
import { hashToken } from "./auth";
import { listActivity, type ActivityRow } from "./activity";
import { phoneExtSchema } from "./admin";
import { OrderError } from "./errors";
import { addDays, vnToday } from "./time";

type Db = PrismaClient;

/** Hoạt động gần đây: số dòng và số ngày nhìn lại. */
export const MY_ACTIVITY_LIMIT = 20;
export const MY_ACTIVITY_DAYS = 30;

export async function getProfile(db: Db, staffId: number) {
  const u = await db.staffUser.findUnique({
    where: { id: staffId },
    include: { departments: { include: { department: { select: { id: true, name: true, floor: true } } }, orderBy: { departmentId: "asc" } } },
  });
  if (!u) throw new OrderError("STAFF_NOT_FOUND", "Không tìm thấy tài khoản");
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    fullName: u.fullName,
    employeeCode: u.employeeCode,
    phoneExt: u.phoneExt,
    role: u.role,
    lastLoginAt: u.lastLoginAt,
    departments: u.departments.map((d) => d.department),
  };
}

/** Nhân viên tự sửa số máy lẻ. Bỏ trống là xóa. */
export async function updateOwnPhoneExt(db: Db, params: { staffId: number; phoneExt: string | null | undefined }) {
  const parsed = phoneExtSchema.safeParse(params.phoneExt);
  if (!parsed.success) throw new OrderError("CONFIG_INVALID", parsed.error.issues[0].message, { field: "phoneExt" });
  const phoneExt = parsed.data ?? null;
  const u = await db.staffUser.findUnique({ where: { id: params.staffId }, select: { username: true, phoneExt: true } });
  if (!u) throw new OrderError("STAFF_NOT_FOUND", "Không tìm thấy tài khoản");
  if (u.phoneExt === phoneExt) return;
  const who = await whoIs(db, { channel: "SYSTEM", userId: params.staffId });
  await db.$transaction([
    db.staffUser.update({ where: { id: params.staffId }, data: { phoneExt } }),
    auditOp(db, who, {
      category: "ACCOUNT",
      action: "PROFILE_UPDATE",
      subject: u.username,
      summary: `${u.username} tự sửa số máy lẻ`,
      before: { phoneExt: u.phoneExt },
      after: { phoneExt },
    }),
  ]);
}

/** Tên máy dễ đọc từ User-Agent: "iPad · Safari", "Windows · Chrome". Không rõ thì "Trình duyệt khác". */
export function deviceLabel(ua: string | null | undefined): string {
  if (!ua) return "Trình duyệt khác";
  const os = /iPad/.test(ua)
    ? "iPad"
    : /iPhone/.test(ua)
      ? "iPhone"
      : /Android/.test(ua)
        ? /Mobile/.test(ua)
          ? "Điện thoại Android"
          : "Máy tính bảng Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Macintosh|Mac OS X/.test(ua)
            ? "Mac"
            : /CrOS/.test(ua)
              ? "Chromebook"
              : /Linux/.test(ua)
                ? "Linux"
                : null;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox\/|FxiOS/.test(ua)
          ? "Firefox"
          : /Chrome\/|CriOS/.test(ua)
            ? "Chrome"
            : /Safari\//.test(ua)
              ? "Safari"
              : null;
  if (!os && !browser) return "Trình duyệt khác";
  return [os, browser].filter(Boolean).join(" · ");
}

/** Các phiên còn hạn của nhân viên, phiên đang dùng lên đầu. */
export async function listMySessions(db: Db, params: { staffId: number; currentToken?: string; now?: Date }) {
  const now = params.now ?? new Date();
  const current = params.currentToken ? hashToken(params.currentToken) : null;
  const rows = await db.staffSession.findMany({
    where: { staffId: params.staffId, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
    select: { id: true, tokenHash: true, createdAt: true, expiresAt: true, userAgent: true },
  });
  return rows
    .map((r) => ({ id: r.id, device: deviceLabel(r.userAgent), createdAt: r.createdAt, expiresAt: r.expiresAt, current: r.tokenHash === current }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/**
 * Đăng xuất một phiên (sessionId) hoặc mọi phiên khác phiên đang dùng (không truyền sessionId).
 * Chỉ đụng tới phiên của chính mình; không bao giờ xóa phiên đang dùng. Trả về số phiên đã đăng xuất.
 */
export async function signOutSessions(db: Db, params: { staffId: number; currentToken: string; sessionId?: number }) {
  const keep = hashToken(params.currentToken);
  const where = { staffId: params.staffId, tokenHash: { not: keep }, ...(params.sessionId ? { id: params.sessionId } : {}) };
  const n = await db.staffSession.count({ where });
  if (!n) return 0;
  const who = await whoIs(db, { channel: "SYSTEM", userId: params.staffId });
  const username = who.name?.match(/\(([^)]+)\)$/)?.[1] ?? null;
  await db.$transaction([
    db.staffSession.deleteMany({ where }),
    auditOp(db, who, {
      category: "LOGIN",
      action: "LOGOUT_OTHERS",
      subject: username,
      summary: params.sessionId ? "Đăng xuất một máy khác" : `Đăng xuất ${n} máy khác`,
    }),
  ]);
  return n;
}

/** 20 thao tác mới nhất của chính mình trong 30 ngày (nhật ký hoạt động và lịch sử phiếu). Đăng nhập, đăng xuất đã có ở mục Phiên. */
export async function myActivity(db: Db, params: { staffId: number; now?: Date }): Promise<ActivityRow[]> {
  const to = vnToday(params.now);
  const { rows } = await listActivity(db, { from: addDays(to, -(MY_ACTIVITY_DAYS - 1)), to, actorId: params.staffId });
  return rows.filter((r) => r.category !== "LOGIN").slice(0, MY_ACTIVITY_LIMIT);
}

/** Khoa phụ trách theo thứ tự id, để chọn sẵn khoa ở màn Điều dưỡng, PVP. */
export async function myDepartmentIds(db: Db, staffId: number): Promise<number[]> {
  const rows = await db.staffDepartment.findMany({ where: { staffId }, select: { departmentId: true }, orderBy: { departmentId: "asc" } });
  return rows.map((r) => r.departmentId);
}
