// Số liệu cho trang chủ nhân viên (NV02): bữa sắp chốt, việc cần xử lý của khoa.

import type { Meal, PrismaClient } from "@prisma/client";
import { addDays, cutoffInstant, toServiceDate, vnDayMonth, vnTime, vnToday } from "./time";
import { MEAL_LABEL } from "./menu";

type Db = PrismaClient;
const ORDER: Meal[] = ["SANG", "TRUA", "TOI"];

/** Bữa gần nhất còn đặt được (chưa qua giờ chốt), xét hôm nay rồi ngày mai. */
export async function nextOpenMeal(db: Db, now: Date = new Date()) {
  const rules = new Map((await db.mealCutoff.findMany()).map((r) => [r.meal, r]));
  const today = vnToday(now);
  for (const date of [today, addDays(today, 1)]) {
    for (const meal of ORDER) {
      const rule = rules.get(meal);
      if (!rule) continue;
      const at = cutoffInstant(toServiceDate(date), rule);
      if (at > now) return { serviceDate: date, meal, cutoffAt: at, label: `${MEAL_LABEL[meal]} ${vnDayMonth(toServiceDate(date))}`, time: vnTime(at) };
    }
  }
  return null;
}

export type WardTodo = { roomId: number; roomCode: string; text: string; pill: string; tone: "warn" | "lock" | "off" };

/** Họ tên để điều dưỡng nhận ra người bệnh (danh sách này chỉ hiện cho điều dưỡng, quản trị); lượt cũ chưa có họ tên thì hiện nhãn. */
const nameOf = (a: { fullName: string | null; label: string }) => a.fullName || a.label;

/** KPI và danh sách "Cần xử lý" của một khoa. */
export async function wardDashboard(db: Db, params: { departmentId: number; now?: Date }) {
  const now = params.now ?? new Date();
  const today = vnToday(now);
  const fromToday = { gte: toServiceDate(today) };
  const next = await nextOpenMeal(db, now);
  const startToday = new Date(toServiceDate(today).getTime() - 7 * 3600_000);
  const endToday = new Date(startToday.getTime() + 24 * 3600_000);

  const rooms = await db.room.findMany({
    where: { departmentId: params.departmentId, active: true },
    include: {
      admissions: {
        where: { OR: [{ dischargedAt: null }, { dischargedAt: { gte: startToday } }, { orders: { some: { status: "OPEN", serviceDate: fromToday } } }] },
        include: {
          orders: { where: { status: "OPEN", serviceDate: fromToday }, select: { serviceDate: true, meal: true, needsReview: true } },
        },
      },
    },
    orderBy: { code: "asc" },
  });

  let notOrdered = 0;
  let needsReview = 0;
  let empty = 0;
  let leavingToday = 0;
  const todo: WardTodo[] = [];
  const unordered: WardTodo[] = [];
  for (const r of rooms) {
    const open = r.admissions.find((a) => !a.dischargedAt);
    if (!open) empty++;
    for (const a of r.admissions) {
      const review = a.orders.filter((o) => o.needsReview).length;
      needsReview += review;
      const leaving =
        (a.dischargedAt && a.dischargedAt >= startToday && a.dischargedAt < endToday) ||
        (a.plannedDischargeAt && a.plannedDischargeAt >= startToday && a.plannedDischargeAt < endToday);
      if (leaving) leavingToday++;
      if (review) todo.push({ roomId: r.id, roomCode: r.code, text: `${nameOf(a)}: ${review} phiếu cần chọn lại món`, pill: "Chọn lại", tone: "warn" });
      if (a.dischargedAt && a.orders.length) {
        todo.push({ roomId: r.id, roomCode: r.code, text: `${nameOf(a)} đã ra viện, còn ${a.orders.length} phiếu vẫn tính phí`, pill: "Hủy muộn", tone: "off" });
      }
      if (!a.dischargedAt && a.lockedUntil && a.lockedUntil > now) {
        todo.push({ roomId: r.id, roomCode: r.code, text: `${nameOf(a)}: mã đặt món bị khóa tới ${vnTime(a.lockedUntil)}`, pill: "Khóa mã", tone: "off" });
      }
      if (!a.dischargedAt && a.plannedDischargeAt) {
        todo.push({ roomId: r.id, roomCode: r.code, text: `${nameOf(a)} ra viện ${vnTime(a.plannedDischargeAt)}, chưa xác nhận`, pill: "Ra viện", tone: "lock" });
      }
    }
    if (open && next && !open.orders.some((o) => o.meal === next.meal && o.serviceDate.toISOString().slice(0, 10) === next.serviceDate)) {
      notOrdered++;
      // Bếp không nấu suất mặc định cho phòng chưa đặt: điều dưỡng cần đi hỏi, nên phòng này nằm trong "Cần xử lý" (xếp cuối).
      unordered.push({ roomId: r.id, roomCode: r.code, text: `${nameOf(open)}: chưa đặt bữa ${next.label.toLowerCase()}, chốt ${next.time}`, pill: "Chưa đặt", tone: "warn" });
    }
  }
  todo.push(...unordered);
  return { next, notOrdered, needsReview, empty, leavingToday, total: rooms.length, todo };
}

export type DeptOption = { id: number; name: string; floor: number; rooms: number; unordered: number };

/**
 * Danh sách khoa cho ô chọn khoa: tầng, số phòng đang dùng, số phòng có bệnh nhân chưa có phiếu
 * cho bữa sắp chốt (cùng cách đếm với số trên mục Lấy yêu cầu). hint là chữ đi kèm số đó.
 */
export async function departmentOptions(db: Db, now: Date = new Date()): Promise<{ options: DeptOption[]; hint: string | null }> {
  const [departments, rooms, next] = await Promise.all([
    db.department.findMany({ orderBy: { id: "asc" } }),
    db.room.groupBy({ by: ["departmentId"], where: { active: true }, _count: { _all: true } }),
    nextOpenMeal(db, now),
  ]);
  const unordered = new Map<number, Set<number>>();
  if (next) {
    const adms = await db.admission.findMany({
      where: { dischargedAt: null, orders: { none: { serviceDate: toServiceDate(next.serviceDate), meal: next.meal, status: "OPEN" } } },
      select: { roomId: true, room: { select: { departmentId: true } } },
    });
    for (const a of adms) unordered.set(a.room.departmentId, (unordered.get(a.room.departmentId) ?? new Set()).add(a.roomId));
  }
  const roomCount = new Map(rooms.map((r) => [r.departmentId, r._count._all]));
  return {
    options: departments.map((d) => ({ id: d.id, name: d.name, floor: d.floor, rooms: roomCount.get(d.id) ?? 0, unordered: unordered.get(d.id)?.size ?? 0 })),
    hint: next ? `phòng chưa đặt bữa ${next.label.toLowerCase()}` : null,
  };
}
