import { cookies } from "next/headers";
import { db } from "@/server/db";
import { nextOpenMeal } from "@/server/dashboard";
import { addDays, vnToday } from "@/server/time";
import { DEPT_COOKIE } from "./dept-cookie";

/** Ngày PVP làm việc: hôm nay hoặc ngày mai; mặc định là ngày của bữa gần nhất còn đặt được. */
export async function pickDate(raw: string | undefined) {
  const today = vnToday();
  if (raw && (raw === today || raw === addDays(today, 1))) return raw;
  return (await nextOpenMeal(db))?.serviceDate ?? today;
}

/** Khoa đang xem: theo đường dẫn, không có thì khoa đã chọn lần trước, không có nữa thì khoa đầu tiên. */
export async function pickDept(raw: string | undefined) {
  const departments = await db.department.findMany({ orderBy: { id: "asc" } });
  const remembered = (await cookies()).get(DEPT_COOKIE)?.value;
  const dept = departments.find((d) => String(d.id) === raw) ?? departments.find((d) => String(d.id) === remembered) ?? departments[0];
  return { dept, departments };
}
