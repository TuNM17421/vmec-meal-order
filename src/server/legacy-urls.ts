// Đường dẫn cũ (tiếng Việt) chuyển sang đường dẫn mới (tiếng Anh). Thuần dữ liệu, chạy trong proxy.ts.
// Giữ để mã QR đã dán ở phòng (/phong/<mã>), link đã chia sẻ và trang đã đánh dấu vẫn mở được.

/** Tiền tố đường dẫn cũ → mới, dài trước ngắn sau. Khớp theo đoạn (không khớp /bep-x). */
const PATHS: [string, string][] = [
  ["/bep/dieu-phoi/in", "/kitchen/board/print"],
  ["/bep/dieu-phoi", "/kitchen/board"],
  ["/bep/cho-chon-lai", "/kitchen/reselections"],
  ["/kitchen/dishes", "/kitchen/dishes"],
  ["/bep/thu-khay", "/kitchen/tray-returns"],
  ["/bep/thuc-don/dang", "/kitchen/menus/publish"],
  ["/bep/thuc-don/mau", "/api/v1/menus/template"],
  ["/bep/thuc-don", "/kitchen/menus"],
  ["/bep", "/kitchen"],
  ["/dieu-duong/in-qr", "/nurse/qr-codes"],
  ["/dieu-duong", "/nurse"],
  ["/doi-mat-khau", "/account/password"],
  ["/pvp/di-buong", "/room-service/rounds"],
  ["/pvp/giao", "/room-service/deliveries"],
  ["/pvp/thu-khay", "/room-service/tray-returns"],
  ["/pvp", "/room-service"],
  ["/quan-tri/tai-khoan", "/admin/accounts"],
  ["/quan-tri/phong/in", "/admin/rooms/print"],
  ["/quan-tri/phong", "/admin/rooms"],
  ["/quan-tri/cau-hinh", "/admin/settings"],
  ["/quan-tri/phan-hoi", "/admin/feedback"],
  ["/quan-tri/nhat-ky/xuat", "/api/v1/activity-logs/export"],
  ["/quan-tri/nhat-ky", "/admin/activity-logs"],
  ["/quan-tri", "/admin"],
  ["/anh-mon", "/api/v1/dish-photos"],
  ["/api/thay-doi", "/api/v1/changes"],
  ["/dang-nhap", "/login"],
  ["/token-thiet-ke", "/design-tokens"],
];

/** Trang người nhà: /phong/<mã>/<trang cũ> → /rooms/<mã>/<trang mới>. */
const ROOM_PAGES: Record<string, string> = {
  chon: "order",
  "da-luu": "order/confirmation",
  "thuc-don": "menu",
  huy: "cancellation",
  "danh-gia": "ratings",
  "gop-y": "feedback",
  "thay-doi": "changes",
};

/** Tên query cũ → mới, dùng chung mọi màn. `loai` tùy màn nên xử lý riêng (LOAI). */
const KEYS: Record<string, string> = {
  ngay: "date",
  bua: "meal",
  khoa: "departmentId",
  phong: "room",
  tuan: "week",
  phieu: "orderId",
  lan: "admissionId",
  man: "screen",
  loc: "filter",
  tu: "from",
  den: "to",
  nguoi: "user",
  vai: "role",
  tt: "status",
  ten: "name",
  nhom: "group",
  anh: "photo",
  the: "tag",
  sua: "edit",
  moi: "create",
  xong: "done",
  xem: "view",
  "khong-mo": "blocked",
  "sua-khoa": "editDepartment",
  "sua-phong": "editRoom",
  w: "width",
  s: "scopes",
};

/** `loai` theo màn (đường dẫn mới). */
const LOAI: [string, string][] = [
  ["/kitchen/board/print", "type"],
  ["/kitchen/menus", "track"],
  ["/admin/activity-logs", "category"],
  ["/rooms/", "type"],
];

/** Giá trị hiển thị trên giao diện (không phải mã trong DB) cũng đổi sang tiếng Anh. */
const VALUES: Record<string, Record<string, string>> = {
  screen: { nhan: "admit", huy: "discharge", "che-do": "diet", sua: "edit", dat: "order", ma: "code", chuyen: "transfer" },
  filter: { "tat-ca": "all", "co-bn": "occupied", "tam-khoa": "locked", "da-khoa": "disabled" },
  tab: { mon: "cooking", "chua-dat": "unordered", kieng: "diets", doi: "changes", loi: "bugs", "khao-sat": "surveys" },
  type: { phieu: "tickets", khach: "guests", loi: "bug", "khao-sat": "survey" },
  track: { "o-cu": "postpartum" },
  photo: { thieu: "missing" },
  tag: { chua: "none" },
  create: { khoa: "department" },
  edit: { moi: "new" },
  view: { khach: "guest" },
};

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

function mapPath(path: string): string | null {
  const room = /^\/phong\/([^/]+)(?:\/(.*))?$/.exec(path);
  if (room) {
    const [, code, rest] = room;
    if (!rest) return `/rooms/${code}`;
    const page = Object.keys(ROOM_PAGES)
      .sort((a, b) => b.length - a.length)
      .find((p) => rest === p || rest.startsWith(`${p}/`));
    return `/rooms/${code}/${page ? ROOM_PAGES[page] + rest.slice(page.length) : rest}`;
  }
  const hit = PATHS.find(([from]) => under(path, from));
  return hit ? hit[1] + path.slice(hit[0].length) : null;
}

function mapQuery(path: string, query: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of query) {
    const key = k === "loai" ? (LOAI.find(([p]) => path.startsWith(p))?.[1] ?? "type") : (KEYS[k] ?? k);
    out.append(key, VALUES[key]?.[v] ?? v);
  }
  return out;
}

/**
 * Đường dẫn mới cho một đường dẫn cũ (kèm tiền tố /vi, /en nếu có), hoặc null nếu không phải đường dẫn cũ.
 * Trang chủ "/" chỉ đổi khi còn query cũ (?khoa=, ?khong-mo=).
 */
export function legacyRedirect(pathname: string, search: string): string | null {
  const m = /^(\/(?:vi|en))?(\/.*)?$/.exec(pathname);
  const locale = m?.[1] ?? "";
  const path = m?.[2] || "/";
  const query = new URLSearchParams(search);
  const legacyKeys = [...query.keys()].some((k) => k in KEYS || k === "loai");
  const next = mapPath(path) ?? (path === "/" && legacyKeys ? "/" : null);
  if (!next) return null;
  const q = mapQuery(next, query).toString();
  return `${locale}${next === "/" && locale ? "" : next}${q ? `?${q}` : ""}`;
}
