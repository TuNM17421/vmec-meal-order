import { db } from "@/server/db";
import { nextOpenMeal } from "@/server/dashboard";
import { addDays, vnToday } from "@/server/time";

/** Ngày PVP làm việc: hôm nay hoặc ngày mai; mặc định là ngày của bữa gần nhất còn đặt được. */
export async function pickDate(raw: string | undefined) {
  const today = vnToday();
  if (raw && (raw === today || raw === addDays(today, 1))) return raw;
  return (await nextOpenMeal(db))?.serviceDate ?? today;
}
