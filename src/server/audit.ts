// Nhật ký hoạt động (bảng audit_log, chỉ thêm dòng). Mỗi thao tác ghi nhật ký trong CÙNG giao dịch
// với việc lưu dữ liệu: lưu được thì chắc chắn có dòng nhật ký, lỗi thì cả hai cùng không lưu.
// Phiếu suất ăn có lịch sử riêng (order_event); màn Nhật ký gộp cả hai để xem.

import type { Channel, Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

/** Ai làm: kênh và tài khoản (nếu là nhân viên). Không truyền thì coi là hệ thống. */
export type Actor = { channel: Channel; userId?: number };
/** Người làm đã tra tên, để ghi lại tên lúc thao tác (sau này đổi tên, khóa tài khoản vẫn đúng). */
export type Who = { id: number | null; name: string | null; role: string };

export const AUDIT_CATEGORY = {
  ADMISSION: "Người bệnh",
  ORDER: "Phiếu suất ăn",
  MENU: "Thực đơn, món",
  ACCOUNT: "Tài khoản",
  CONFIG: "Phòng, cấu hình",
  LOGIN: "Đăng nhập",
} as const;
export type AuditCategory = keyof typeof AUDIT_CATEGORY;

export type AuditEntry = {
  category: AuditCategory;
  action: string;
  summary: string;
  subject?: string | null;
  roomCode?: string | null;
  admissionId?: number | null;
  before?: Prisma.InputJsonValue | null;
  after?: Prisma.InputJsonValue | null;
};

const CHANNEL_ROLE: Record<Channel, string> = { QR: "PATIENT", PVP: "PVP", NURSE: "NURSE", KITCHEN: "KITCHEN", SYSTEM: "SYSTEM" };

/** Tra tên người làm. Gọi trước khi mở giao dịch (hoặc trong giao dịch, truyền tx). */
export async function whoIs(db: Db | Tx, actor?: Actor | null): Promise<Who> {
  if (!actor) return { id: null, name: null, role: "SYSTEM" };
  if (!actor.userId) return { id: null, name: actor.channel === "QR" ? "Người nhà" : null, role: CHANNEL_ROLE[actor.channel] };
  const s = await db.staffUser.findUnique({ where: { id: actor.userId }, select: { displayName: true, username: true, role: true } });
  return s ? { id: actor.userId, name: `${s.displayName} (${s.username})`, role: s.role } : { id: actor.userId, name: null, role: CHANNEL_ROLE[actor.channel] };
}

function data(who: Who, e: AuditEntry): Prisma.AuditLogCreateInput {
  return {
    actorId: who.id,
    actorName: who.name,
    actorRole: who.role,
    category: e.category,
    action: e.action,
    summary: e.summary.slice(0, 500),
    subject: e.subject ?? null,
    roomCode: e.roomCode ?? null,
    admissionId: e.admissionId ?? null,
    before: e.before ?? undefined,
    after: e.after ?? undefined,
  };
}

/** Dòng nhật ký để đưa vào db.$transaction([...]) cùng thao tác chính. */
export function auditOp(db: Db, who: Who, e: AuditEntry) {
  return db.auditLog.create({ data: data(who, e) });
}

/** Ghi nhật ký trong giao dịch đang mở (tx của db.$transaction(async (tx) => ...)). */
export async function audit(tx: Tx, who: Who, e: AuditEntry) {
  await tx.auditLog.create({ data: data(who, e) });
}

/** Chỉ giữ các trường đã đổi, để dòng nhật ký gọn: { before: {a: 1}, after: {a: 2} }. */
export function changed<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of Object.keys(after)) {
    const x = before[k];
    const y = after[k];
    if (JSON.stringify(x) !== JSON.stringify(y)) {
      b[k] = x instanceof Date ? x.toISOString() : (x ?? null);
      a[k] = y instanceof Date ? y.toISOString() : (y ?? null);
    }
  }
  return { before: b as Prisma.InputJsonValue, after: a as Prisma.InputJsonValue, any: Object.keys(a).length > 0 };
}
