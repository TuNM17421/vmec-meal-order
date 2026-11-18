// Màn Quản trị › Nhật ký hoạt động: gộp audit_log (người bệnh, thực đơn, tài khoản, cấu hình, đăng nhập)
// với order_event (lịch sử phiếu suất ăn) thành một dòng thời gian để truy vết sự cố.

import type { Channel, Meal, Prisma, PrismaClient } from "@prisma/client";
import { AUDIT_CATEGORY, type AuditCategory } from "./audit";
import { MEAL_LABEL } from "./menu";
import { purgeOldSignatures } from "./signature";
import { DELIVERY_ACTIONS } from "./delivery";

const SIGNER_LABEL: Record<string, string> = { PATIENT: "Người bệnh", FAMILY: "Người nhà" };
import { addDays, vnInstant } from "./time";

type Db = PrismaClient;

export const ACTOR_ROLE_LABEL: Record<string, string> = {
  KITCHEN: "Bếp",
  PVP: "Phục vụ phòng",
  NURSE: "Điều dưỡng",
  ADMIN: "Quản trị",
  PATIENT: "Người nhà",
  SYSTEM: "Hệ thống",
};

const ORDER_ACTION: Record<string, string> = {
  CREATE: "Đặt suất",
  UPDATE: "Sửa phiếu",
  UPDATE_AFTER_CUTOFF: "Sửa phiếu sau giờ chốt",
  REOPEN: "Đặt lại phiếu đã hủy",
  CANCEL_ON_REQUEST: "Hủy phiếu theo yêu cầu",
  FLAG_DIET_CHANGE: "Phiếu cần chọn lại vì đổi chế độ ăn",
  FLAG_MENU_CHANGE: "Phiếu cần chọn lại vì bếp bỏ món",
  DELIVER: "Đã giao suất",
  NOT_DELIVERED: "Chưa giao được suất",
  DELIVERY_UNDO: "Bỏ đánh dấu giao suất",
};
const CHANNEL_ROLE: Record<Channel, string> = { QR: "PATIENT", PVP: "PVP", NURSE: "NURSE", KITCHEN: "KITCHEN", SYSTEM: "SYSTEM" };

export type ActivityFilter = {
  /** Ngày VN, YYYY-MM-DD, tính cả hai đầu. */
  from: string;
  to: string;
  category?: AuditCategory | null;
  roomCode?: string | null;
  actorId?: number | null;
  q?: string | null;
};

export type ActivityRow = {
  key: string;
  at: Date;
  category: AuditCategory;
  categoryLabel: string;
  action: string;
  actorName: string | null;
  actorRole: string;
  roomCode: string | null;
  subject: string | null;
  summary: string;
  /** Các dòng "trường: trước → sau" để xem chi tiết. */
  details: string[];
  /** Chữ ký xác nhận suất khách (BN-03c): nét ký (khung 350×132), null khi đã quá hạn giữ ảnh. */
  signature?: { signer: string; path: string | null };
};

export const ACTIVITY_LIMIT = 500;

function val(v: unknown): string {
  if (v === null || v === undefined || v === "") return "trống";
  if (Array.isArray(v)) return v.length ? v.map(val).join(", ") : "trống";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Chi tiết trước/sau dạng "trường: cũ → mới". */
function diffLines(before: Prisma.JsonValue | null, after: Prisma.JsonValue | null): string[] {
  const b = (before && typeof before === "object" && !Array.isArray(before) ? before : {}) as Record<string, unknown>;
  const a = (after && typeof after === "object" && !Array.isArray(after) ? after : {}) as Record<string, unknown>;
  if (Array.isArray(before) || Array.isArray(after)) {
    return [...(before ? [`Trước: ${JSON.stringify(before)}`] : []), ...(after ? [`Sau: ${JSON.stringify(after)}`] : [])];
  }
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  return keys.map((k) => (k in b && k in a ? `${k}: ${val(b[k])} → ${val(a[k])}` : k in a ? `${k}: ${val(a[k])}` : `${k}: ${val(b[k])} → (bỏ)`));
}

type Snap = { status?: string; lines?: { kind: string; dishId: number; quantity: number; tags: string[]; choices: string[]; note: string | null }[] };

function orderText(s: Snap | null, dish: Map<number, string>): string {
  if (!s?.lines) return "trống";
  if (s.status === "CANCELLED") return "đã hủy";
  const part = (l: NonNullable<Snap["lines"]>[number]) =>
    `${l.kind === "PATIENT" ? "BN" : "Khách"}: ${dish.get(l.dishId) ?? `món #${l.dishId}`}${l.quantity > 1 ? ` x${l.quantity}` : ""}${l.tags.length ? ` (${l.tags.join(", ")})` : ""}${l.note ? ` · "${l.note}"` : ""}`;
  return s.lines.length ? s.lines.map(part).join("; ") : "không món";
}

export async function listActivity(db: Db, f: ActivityFilter): Promise<{ rows: ActivityRow[]; truncated: boolean }> {
  await purgeOldSignatures(db);
  const range = { gte: vnInstant(f.from, "00:00"), lt: vnInstant(addDays(f.to, 1), "00:00") };
  const q = f.q?.trim() || null;
  const wantAudit = f.category !== "ORDER";
  const wantOrders = !f.category || f.category === "ORDER";

  const audits = wantAudit
    ? await db.auditLog.findMany({
        where: {
          createdAt: range,
          ...(f.category ? { category: f.category } : {}),
          ...(f.roomCode ? { roomCode: f.roomCode } : {}),
          ...(f.actorId ? { actorId: f.actorId } : {}),
          ...(q ? { OR: [{ summary: { contains: q, mode: "insensitive" } }, { subject: { contains: q, mode: "insensitive" } }] } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: ACTIVITY_LIMIT + 1,
      })
    : [];

  const events = wantOrders
    ? await db.orderEvent.findMany({
        where: {
          createdAt: range,
          ...(f.actorId ? { actorId: f.actorId } : {}),
          ...(f.roomCode || q
            ? { order: { ...(f.roomCode ? { room: { code: f.roomCode } } : {}), ...(q ? { admission: { label: { contains: q, mode: "insensitive" as const } } } : {}) } }
            : {}),
        },
        orderBy: { createdAt: "desc" },
        take: ACTIVITY_LIMIT + 1,
        include: { order: { select: { serviceDate: true, meal: true, room: { select: { code: true } }, admission: { select: { label: true } } } } },
      })
    : [];

  const staffIds = [...new Set(events.map((e) => e.actorId).filter((x): x is number => !!x))];
  const dishIds = new Set<number>();
  for (const e of events) for (const s of [e.before, e.after] as Snap[]) for (const l of s?.lines ?? []) dishIds.add(l.dishId);
  const [staff, dishes] = await Promise.all([
    staffIds.length ? db.staffUser.findMany({ where: { id: { in: staffIds } }, select: { id: true, displayName: true, username: true, role: true } }) : [],
    dishIds.size ? db.dish.findMany({ where: { id: { in: [...dishIds] } }, select: { id: true, name: true } }) : [],
  ]);
  const staffMap = new Map(staff.map((s) => [s.id, s]));
  const dishMap = new Map(dishes.map((d) => [d.id, d.name]));

  const rows: ActivityRow[] = [
    ...audits.map((a) => ({
      key: `a${a.id}`,
      at: a.createdAt,
      category: a.category as AuditCategory,
      categoryLabel: AUDIT_CATEGORY[a.category as AuditCategory] ?? a.category,
      action: a.action,
      actorName: a.actorName,
      actorRole: a.actorRole,
      roomCode: a.roomCode,
      subject: a.subject,
      summary: a.summary,
      details: diffLines(a.before, a.after),
    })),
    ...events.map((e) => {
      const s = e.actorId ? staffMap.get(e.actorId) : undefined;
      const d = e.order.serviceDate.toISOString().slice(0, 10);
      const when = `bữa ${MEAL_LABEL[e.order.meal as Meal].toLowerCase()} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
      const before = e.before as Snap | null;
      const after = e.after as Snap | null;
      return {
        key: `o${e.id}`,
        at: e.createdAt,
        category: "ORDER" as const,
        categoryLabel: AUDIT_CATEGORY.ORDER,
        action: e.action,
        actorName: s ? `${s.displayName} (${s.username})` : e.channel === "QR" ? "Người nhà" : null,
        actorRole: s?.role ?? CHANNEL_ROLE[e.channel],
        roomCode: e.order.room.code,
        subject: e.order.admission.label,
        summary: `${ORDER_ACTION[e.action] ?? e.action} ${when} của ${e.order.admission.label}${e.reason ? `. Lý do: ${e.reason}` : ""}`,
        // Giao suất không sửa phiếu: lý do đã nằm trong dòng tóm tắt.
        details: DELIVERY_ACTIONS.includes(e.action)
          ? []
          : [
              ...(before ? [`Trước: ${orderText(before, dishMap)}`] : []),
              ...(after ? [`Sau: ${orderText(after, dishMap)}`] : []),
              ...(e.signer ? [`Ký xác nhận suất khách: ${SIGNER_LABEL[e.signer] ?? e.signer}${e.signature ? "" : " (ảnh ký đã xóa sau 90 ngày)"}`] : []),
            ],
        ...(e.signer ? { signature: { signer: SIGNER_LABEL[e.signer] ?? e.signer, path: e.signature } } : {}),
      };
    }),
  ].sort((x, y) => y.at.getTime() - x.at.getTime());

  return { rows: rows.slice(0, ACTIVITY_LIMIT), truncated: rows.length > ACTIVITY_LIMIT };
}

/** Người từng làm thao tác (để lọc): mọi tài khoản nhân viên, kể cả đã khóa. */
export function activityActors(db: Db) {
  return db.staffUser.findMany({ orderBy: [{ role: "asc" }, { username: "asc" }], select: { id: true, displayName: true, username: true, role: true } });
}
