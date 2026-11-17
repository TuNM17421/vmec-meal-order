import { AUDIT_CATEGORY, type AuditCategory } from "@/server/audit";
import type { ActivityFilter } from "@/server/activity";
import { addDays, vnToday } from "@/server/time";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const one = (v: string | string[] | null | undefined) => (typeof v === "string" ? v : undefined);

/** Đọc bộ lọc từ query (?tu=&den=&loai=&phong=&nguoi=&q=). Mặc định 7 ngày gần nhất. */
export function readFilter(sp: Record<string, string | string[] | undefined>): ActivityFilter {
  const today = vnToday();
  let from = one(sp.tu);
  let to = one(sp.den);
  if (!to || !ISO.test(to)) to = today;
  if (!from || !ISO.test(from)) from = addDays(to, -6);
  if (from > to) [from, to] = [to, from];
  const loai = one(sp.loai);
  const nguoi = Number(one(sp.nguoi));
  return {
    from,
    to,
    category: loai && loai in AUDIT_CATEGORY ? (loai as AuditCategory) : null,
    roomCode: one(sp.phong)?.trim() || null,
    actorId: Number.isInteger(nguoi) && nguoi > 0 ? nguoi : null,
    q: one(sp.q)?.trim().slice(0, 60) || null,
  };
}

export function filterQuery(f: ActivityFilter): string {
  const p = new URLSearchParams({ tu: f.from, den: f.to });
  if (f.category) p.set("loai", f.category);
  if (f.roomCode) p.set("phong", f.roomCode);
  if (f.actorId) p.set("nguoi", String(f.actorId));
  if (f.q) p.set("q", f.q);
  return p.toString();
}
