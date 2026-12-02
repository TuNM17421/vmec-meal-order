// Danh mục màn của thanh điều hướng trái (NV-04). Thuần dữ liệu, dùng được cả ở server lẫn trình duyệt.

import type { Area } from "./auth";

/** Cookie ghi lựa chọn Thu gọn thanh trái (màn từ 1280px). */
export const NAV_COOKIE = "nav_thu_gon";

export type NavKey =
  | "home"
  | "rooms"
  | "ward"
  | "rounds"
  | "deliver"
  | "trays"
  | "board"
  | "menu"
  | "publish"
  | "dishes"
  | "feedback"
  | "staff"
  | "qr"
  | "config"
  | "appFeedback"
  | "activity";

export type NavItem = { key: NavKey; href: string; label: string; short: string; area: Area };
export type NavGroup = { label: string | null; items: NavItem[]; /** Gập được, mặc định gập (Khoa, Bếp của quản trị). */ fold?: boolean };

/** Thứ tự và nhãn theo canvas NV-04. `short` là nhãn dưới icon ở dạng rail (máy tính bảng). */
export const NAV_GROUPS: NavGroup[] = [
  { label: null, items: [{ key: "home", href: "/", label: "Trang chủ", short: "Trang chủ", area: "any" }] },
  {
    label: "Khoa",
    items: [
      { key: "rooms", href: "/nurse", label: "Danh sách phòng", short: "Phòng", area: "nurse" },
      { key: "ward", href: "/room-service", label: "Tổng quan khoa", short: "Tổng quan", area: "pvp" },
      { key: "rounds", href: "/room-service/rounds", label: "Lấy yêu cầu", short: "Lấy yêu cầu", area: "pvp" },
      { key: "deliver", href: "/room-service/deliveries", label: "Giao suất", short: "Giao suất", area: "pvp" },
      { key: "trays", href: "/room-service/tray-returns", label: "Thu khay", short: "Thu khay", area: "pvp" },
    ],
  },
  {
    label: "Bếp",
    items: [
      { key: "board", href: "/kitchen/board", label: "Bảng điều phối", short: "Điều phối", area: "kitchen" },
      { key: "menu", href: "/kitchen/menus", label: "Thực đơn tuần", short: "Thực đơn", area: "kitchen" },
      { key: "publish", href: "/kitchen/menus/publish", label: "Đăng thực đơn", short: "Đăng", area: "kitchen" },
      { key: "dishes", href: "/kitchen/dishes", label: "Danh mục món", short: "Món", area: "kitchen" },
      { key: "feedback", href: "/kitchen/tray-returns", label: "Thu khay và phản hồi", short: "Phản hồi", area: "kitchen" },
    ],
  },
  {
    label: "Quản trị",
    items: [
      { key: "staff", href: "/admin/accounts", label: "Tài khoản", short: "Tài khoản", area: "admin" },
      { key: "qr", href: "/admin/rooms", label: "Phòng và mã QR", short: "Mã QR", area: "admin" },
      { key: "config", href: "/admin/settings", label: "Cấu hình", short: "Cấu hình", area: "admin" },
      { key: "appFeedback", href: "/admin/feedback", label: "Phản hồi app", short: "Góp ý", area: "admin" },
      { key: "activity", href: "/admin/activity-logs", label: "Nhật ký hoạt động", short: "Nhật ký", area: "admin" },
    ],
  },
];

/**
 * Mục đang mở: mục có href khớp dài nhất với đường dẫn, để /kitchen/menus/publish
 * sáng "Đăng thực đơn" chứ không sáng "Thực đơn tuần".
 */
export function activeNav(groups: NavGroup[], pathname: string): NavKey | null {
  let best: NavItem | null = null;
  for (const i of groups.flatMap((g) => g.items)) {
    const hit = i.href === "/" ? pathname === "/" : pathname === i.href || pathname.startsWith(`${i.href}/`);
    if (hit && (!best || i.href.length > best.href.length)) best = i;
  }
  return best?.key ?? null;
}

export type NavBadges = Partial<Record<NavKey, number>>;

/** Số trên mục nghĩa là gì: hiện khi rê chuột và cho trình đọc màn hình. */
export const NAV_BADGE_HINT: Partial<Record<NavKey, string>> = {
  rooms: "việc cần xử lý của khoa",
  rounds: "phòng chưa đặt bữa sắp tới",
  trays: "khay chưa thu của bữa vừa phát",
  board: "phiếu đổi sau giờ chốt hôm nay",
  appFeedback: "báo lỗi chưa xem",
};
