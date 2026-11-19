import type { Meal } from "@prisma/client";

// Bệnh viện dùng giờ Việt Nam (UTC+7, không có giờ mùa hè).
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export type CutoffRule = {
  meal: Meal;
  dayOffset: number;
  time: string;
  /** Giờ chốt mới quản trị đã đặt, áp dụng cho các ngày phục vụ từ `nextFrom` trở đi. */
  nextDayOffset?: number | null;
  nextTime?: string | null;
  nextFrom?: Date | null;
};

/** Giờ chốt áp dụng cho một ngày phục vụ (tính cả giờ chốt mới đã hẹn). */
export function effectiveRule(serviceDate: Date, rule: CutoffRule): { dayOffset: number; time: string } {
  if (rule.nextFrom && rule.nextTime != null && rule.nextDayOffset != null && serviceDate.getTime() >= rule.nextFrom.getTime()) {
    return { dayOffset: rule.nextDayOffset, time: rule.nextTime };
  }
  return { dayOffset: rule.dayOffset, time: rule.time };
}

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
  const r = effectiveRule(serviceDate, rule);
  const [h, m] = r.time.split(":").map(Number);
  const dayMs = 24 * 60 * 60 * 1000;
  const localMidnightUtc = serviceDate.getTime() - VN_OFFSET_MS;
  return new Date(localMidnightUtc + r.dayOffset * dayMs + (h * 60 + m) * 60 * 1000);
}

export function isPastCutoff(serviceDate: Date, rule: CutoffRule, now: Date): boolean {
  return now.getTime() >= cutoffInstant(serviceDate, rule).getTime();
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Cộng `n` ngày vào ngày phục vụ "YYYY-MM-DD". */
export function addDays(iso: string, n: number): string {
  return formatServiceDate(new Date(toServiceDate(iso).getTime() + n * DAY_MS));
}

/** Thứ Hai của tuần chứa ngày `iso`, dạng "YYYY-MM-DD". */
export function mondayOf(iso: string): string {
  const dow = (toServiceDate(iso).getUTCDay() + 6) % 7;
  return addDays(iso, -dow);
}

/** 7 ngày từ thứ Hai `monday`. */
export function weekDays(monday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

const WEEKDAY = {
  vi: ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};
const WEEKDAY_SHORT = {
  vi: ["CN", "T2", "T3", "T4", "T5", "T6", "T7"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};
const lang = (locale?: string) => (locale === "en" ? "en" : "vi");

/** "Thứ Hai 09/11" (tiếng Anh: "Monday 09/11"). */
export function labelDay(iso: string, locale?: string): string {
  const d = toServiceDate(iso);
  return `${WEEKDAY[lang(locale)][d.getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** Tên thứ: "Thứ Hai" / "Monday". */
export function weekdayName(iso: string, locale?: string): string {
  return WEEKDAY[lang(locale)][toServiceDate(iso).getUTCDay()];
}

/** "T2 09/11" (tiếng Anh: "Mon 09/11"). */
/** Thứ viết tắt (T2, CN hoặc Mon, Sun). */
export function weekdayShort(iso: string, locale?: string): string {
  return WEEKDAY_SHORT[lang(locale)][toServiceDate(iso).getUTCDay()];
}

export function shortDay(iso: string, locale?: string): string {
  return `${WEEKDAY_SHORT[lang(locale)][toServiceDate(iso).getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** Giờ Việt Nam "HH:MM" của một thời điểm. */
export function vnTime(d: Date): string {
  return new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(11, 16);
}

/** "dd/mm" theo giờ Việt Nam. */
export function vnDayMonth(d: Date): string {
  const s = new Date(d.getTime() + VN_OFFSET_MS).toISOString();
  return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
}

/** Thời điểm UTC của giờ Việt Nam "HH:MM" trong ngày `iso`. */
export function vnInstant(iso: string, hhmm: string): Date {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) throw new Error(`Giờ không hợp lệ: ${hhmm}`);
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(toServiceDate(iso).getTime() - VN_OFFSET_MS + (h * 60 + m) * 60_000);
}
