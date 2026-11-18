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
      { key: "rooms", href: "/dieu-duong", label: "Danh sách phòng", short: "Phòng", area: "nurse" },
      { key: "ward", href: "/pvp", label: "Tổng quan khoa", short: "Tổng quan", area: "pvp" },
      { key: "rounds", href: "/pvp/di-buong", label: "Lấy yêu cầu", short: "Lấy yêu cầu", area: "pvp" },
      { key: "deliver", href: "/pvp/giao", label: "Giao suất", short: "Giao suất", area: "pvp" },
      { key: "trays", href: "/pvp/thu-khay", label: "Thu khay", short: "Thu khay", area: "pvp" },
    ],
  },
  {
    label: "Bếp",
    items: [
      { key: "board", href: "/bep/dieu-phoi", label: "Bảng điều phối", short: "Điều phối", area: "kitchen" },
      { key: "menu", href: "/bep/thuc-don", label: "Thực đơn tuần", short: "Thực đơn", area: "kitchen" },
      { key: "publish", href: "/bep/thuc-don/dang", label: "Đăng thực đơn", short: "Đăng", area: "kitchen" },
      { key: "dishes", href: "/bep/mon", label: "Danh mục món", short: "Món", area: "kitchen" },
      { key: "feedback", href: "/bep/thu-khay", label: "Thu khay và phản hồi", short: "Phản hồi", area: "kitchen" },
    ],
  },
  {
    label: "Quản trị",
    items: [
      { key: "staff", href: "/quan-tri/tai-khoan", label: "Tài khoản", short: "Tài khoản", area: "admin" },
      { key: "qr", href: "/quan-tri/phong", label: "Phòng và mã QR", short: "Mã QR", area: "admin" },
      { key: "config", href: "/quan-tri/cau-hinh", label: "Cấu hình", short: "Cấu hình", area: "admin" },
      { key: "appFeedback", href: "/quan-tri/phan-hoi", label: "Phản hồi app", short: "Góp ý", area: "admin" },
      { key: "activity", href: "/quan-tri/nhat-ky", label: "Nhật ký hoạt động", short: "Nhật ký", area: "admin" },
    ],
  },
];

/**
 * Mục đang mở: mục có href khớp dài nhất với đường dẫn, để /bep/thuc-don/dang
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
