import type { Meal } from "@prisma/client";

// Bệnh viện dùng giờ Việt Nam (UTC+7, không có giờ mùa hè).
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export type CutoffRule = { meal: Meal; dayOffset: number; time: string };

/** Ngày phục vụ dạng "YYYY-MM-DD" -> Date lúc 00:00 UTC (khớp cột @db.Date). */
export function toServiceDate(iso: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`Ngày không hợp lệ: ${iso}`);
  return new Date(`${iso}T00:00:00.000Z`);
}

export function formatServiceDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Ngày hôm nay theo giờ Việt Nam, dạng "YYYY-MM-DD". */
export function vnToday(now: Date = new Date()): string {
  return new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Thời điểm chốt (UTC) của một bữa trong một ngày phục vụ. */
export function cutoffInstant(serviceDate: Date, rule: CutoffRule): Date {
  const [h, m] = rule.time.split(":").map(Number);
  const dayMs = 24 * 60 * 60 * 1000;
  const localMidnightUtc = serviceDate.getTime() - VN_OFFSET_MS;
  return new Date(localMidnightUtc + rule.dayOffset * dayMs + (h * 60 + m) * 60 * 1000);
}

export function isPastCutoff(serviceDate: Date, rule: CutoffRule, now: Date): boolean {
  return now.getTime() >= cutoffInstant(serviceDate, rule).getTime();
}
