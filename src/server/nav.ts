// Thanh điều hướng bên trái (NV-04): danh sách màn theo nhóm và số việc cần xử lý trên từng mục.
// Danh mục màn nằm ở nav-model.ts; ở đây lọc theo vai trò và đếm việc. Không phụ thuộc Next.js để kiểm thử được.

import type { PrismaClient, StaffRole } from "@prisma/client";
import { canAccess, type Area } from "./auth";
import { NAV_GROUPS, type NavBadges, type NavGroup, type NavKey } from "./nav-model";
import { nextOpenMeal, wardDashboard } from "./dashboard";
import { lastServedMeal } from "./feedback";
import { newBugCount } from "./app-feedback";
import { cutoffInstant, toServiceDate, vnToday } from "./time";

type Db = PrismaClient;

/** Chỉ giữ các mục vai trò được vào; nhóm không còn mục nào thì bỏ cả nhóm. */
export function navGroups(role: StaffRole): NavGroup[] {
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => canAccess(role, i.area)) })).filter((g) => g.items.length > 0);
  if (role !== "ADMIN") return groups;
  // Quản trị: nhóm "Quản trị" ngay dưới Trang chủ; Khoa và Bếp gập lại (ít dùng), mở ra khi cần.
  const admin = groups.filter((g) => g.label === "Quản trị");
  const rest = groups.filter((g) => g.label !== "Quản trị");
  return [rest[0], ...admin, ...rest.slice(1).map((g) => (g.label ? { ...g, fold: true } : g))];
}

/**
 * Số việc cần xử lý (số màu cam). Chỉ đếm cho mục vai trò thấy được, mỗi số một câu đếm nhẹ.
 *  - Danh sách phòng: phiếu từ hôm nay cần chọn lại món (bếp đổi thực đơn hoặc chế độ ăn vừa đổi).
 *  - Lấy yêu cầu: phòng có bệnh nhân chưa có phiếu cho bữa sắp chốt.
 *  - Thu khay: khay của bữa vừa phát chưa ghi mức ăn.
 *  - Bảng điều phối: phiếu hôm nay bị đổi sau giờ chốt.
 */
export async function navBadges(db: Db, params: { role: StaffRole; now?: Date; departmentId?: number }): Promise<NavBadges> {
  const now = params.now ?? new Date();
  const today = toServiceDate(vnToday(now));
  const can = (a: Area) => canAccess(params.role, a);
  const out: NavBadges = {};
  const jobs: Promise<void>[] = [];

  if (can("nurse")) {
    jobs.push(
      // Khớp danh sách "Cần xử lý" ở Trang chủ của khoa đang chọn.
      (params.departmentId ? Promise.resolve(params.departmentId) : db.department.findFirst({ orderBy: { id: "asc" } }).then((d) => d?.id)).then(async (departmentId) => {
        if (departmentId) out.rooms = (await wardDashboard(db, { departmentId, now })).todo.length;
      }),
    );
  }
  if (can("pvp")) {
    jobs.push(
      nextOpenMeal(db, now).then(async (next) => {
        if (!next) return;
        out.rounds = await db.admission.count({
          where: { dischargedAt: null, orders: { none: { serviceDate: toServiceDate(next.serviceDate), meal: next.meal, status: "OPEN" } } },
        });
      }),
    );
    const served = lastServedMeal(now);
    jobs.push(
      db.mealOrder
        .count({
          where: { serviceDate: toServiceDate(served.date), meal: served.meal, status: "OPEN", lines: { some: { kind: "PATIENT" } }, feedback: null },
        })
        .then((n) => void (out.trays = n)),
    );
  }
  if (can("kitchen")) {
    jobs.push(
      db.mealCutoff.findMany().then(async (rules) => {
        // Đổi sau giờ chốt: cùng điều kiện với cột "Đổi sau giờ chốt" của bảng điều phối, gộp cả 3 bữa hôm nay.
        const counts = await Promise.all(
          rules.map((r) =>
            db.orderEvent.count({
              where: {
                order: { serviceDate: today, meal: r.meal, status: "OPEN" },
                OR: [{ action: "UPDATE_AFTER_CUTOFF" }, { createdAt: { gt: cutoffInstant(today, r) }, reason: { not: null }, action: { not: "CANCEL_ON_REQUEST" } }],
              },
            }),
          ),
        );
        out.board = counts.reduce((a, b) => a + b, 0);
      }),
    );
  }
  if (can("admin")) jobs.push(newBugCount(db).then((n) => void (out.appFeedback = n)));
  await Promise.all(jobs);
  for (const k of Object.keys(out) as NavKey[]) if (!out[k]) delete out[k];
  return out;
}
