import { cache } from "react";
import { cookies } from "next/headers";
import { db } from "@/server/db";
import { departmentOptions, nextOpenMeal } from "@/server/dashboard";
import { addDays, vnToday } from "@/server/time";
import { currentStaff } from "@/server/session";
import { myDepartmentIds } from "@/server/profile";
import { DEPT_COOKIE } from "./dept-cookie";

/** Ngày PVP làm việc: hôm nay hoặc ngày mai; mặc định là ngày của bữa gần nhất còn đặt được. */
export async function pickDate(raw: string | undefined) {
  const today = vnToday();
  if (raw && (raw === today || raw === addDays(today, 1))) return raw;
  return (await nextOpenMeal(db))?.serviceDate ?? today;
}

/** Một lần truy vấn cho mỗi lượt tải trang, dù trang gọi pickDept nhiều chỗ. */
const loadOptions = cache(() => departmentOptions(db));
const loadMine = cache(async () => {
  const me = await currentStaff();
  return me ? myDepartmentIds(db, me.id) : [];
});

/**
 * Khoa đang xem: theo đường dẫn; không có thì khoa đã chọn lần trước trên máy này nếu là khoa mình phụ trách
 * (hoặc mình chưa được gán khoa nào); không có nữa thì khoa phụ trách đầu tiên, rồi khoa đã chọn lần trước, rồi khoa đầu tiên.
 * Khoa phụ trách xếp lên đầu ô chọn khoa. Kèm số liệu cho ô chọn khoa.
 */
export async function pickDept(raw: string | undefined) {
  const [{ options, hint }, jar, mine] = await Promise.all([loadOptions(), cookies(), loadMine()]);
  const own = new Set(mine);
  const departments = own.size ? [...options.filter((d) => own.has(d.id)), ...options.filter((d) => !own.has(d.id))] : options;
  const remembered = jar.get(DEPT_COOKIE)?.value;
  const byId = (id: string | number | undefined) => (id === undefined ? undefined : departments.find((d) => String(d.id) === String(id)));
  const rememberedOwn = remembered && (!own.size || own.has(Number(remembered))) ? byId(remembered) : undefined;
  const dept = byId(raw) ?? rememberedOwn ?? byId(mine[0]) ?? byId(remembered) ?? departments[0];
  return { dept, departments, mine, hint };
}
