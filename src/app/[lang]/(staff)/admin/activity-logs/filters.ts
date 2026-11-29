import { AUDIT_CATEGORY, type AuditCategory } from "@/server/audit";
import type { ActivityFilter } from "@/server/activity";
import { addDays, vnToday } from "@/server/time";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const one = (v: string | string[] | null | undefined) => (typeof v === "string" ? v : undefined);

/** Đọc bộ lọc từ query (?from=&to=&category=&room=&user=&q=). Mặc định 7 ngày gần nhất. */
export function readFilter(sp: Record<string, string | string[] | undefined>): ActivityFilter {
  const today = vnToday();
  let from = one(sp.from);
  let to = one(sp.to);
  if (!to || !ISO.test(to)) to = today;
  if (!from || !ISO.test(from)) from = addDays(to, -6);
  if (from > to) [from, to] = [to, from];
  const loai = one(sp.category);
  const nguoi = Number(one(sp.user));
  return {
    from,
    to,
    category: loai && loai in AUDIT_CATEGORY ? (loai as AuditCategory) : null,
    roomCode: one(sp.room)?.trim() || null,
    actorId: Number.isInteger(nguoi) && nguoi > 0 ? nguoi : null,
    q: one(sp.q)?.trim().slice(0, 60) || null,
  };
}

export function filterQuery(f: ActivityFilter): string {
  const p = new URLSearchParams({ from: f.from, to: f.to });
  if (f.category) p.set("category", f.category);
  if (f.roomCode) p.set("room", f.roomCode);
  if (f.actorId) p.set("user", String(f.actorId));
  if (f.q) p.set("q", f.q);
  return p.toString();
}
