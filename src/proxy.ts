import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE, pickLocale } from "@/i18n/locales";
import { DEVICE_COOKIE, DEVICE_RE, newDeviceId } from "@/server/device-id";
import { legacyRedirect } from "@/server/legacy-urls";

// Kiểm tra sớm: chưa có cookie phiên thì chuyển sang trang đăng nhập.
// Đây chỉ là bước lạc quan; quyền thật được kiểm tra trong requireStaff() ở từng trang và action.
// /rooms: trang QR của người bệnh, kiểm tra bằng mã 4 số và phiên riêng (patient-session.ts).
const PUBLIC_PATHS = ["/login", "/api/v1/dish-photos", "/rooms"];

/**
 * Ngôn ngữ không nằm trên đường dẫn (mã QR đã in vẫn dùng được): /x chạy ngầm trang /vi/x hoặc /en/x theo cookie
 * ngon_ngu, chưa chọn thì theo trình duyệt. Viết lại ở đây (không dùng rewrites trong next.config) để giữ nguyên
 * query: rewrites của next.config báo query rỗng cho bộ định tuyến phía trình duyệt, nên bấm Link chỉ đổi query
 * (?room=…, ?filter=…) thì trình duyệt dùng lại trang cũ trong bộ nhớ đệm và màn không đổi.
 * Dùng request.nextUrl.clone() để cùng origin với yêu cầu (chạy "next start -H 127.0.0.1" vẫn là rewrite nội bộ).
 */
function localized(request: NextRequest, given?: Headers) {
  const { pathname } = request.nextUrl;
  // Mã máy (server/device.ts): máy chưa có thì cấp mới, gửi kèm luôn yêu cầu này để action đầu tiên cũng có mã.
  const device = request.cookies.get(DEVICE_COOKIE)?.value;
  const fresh = device && DEVICE_RE.test(device) ? null : newDeviceId();
  let headers = given;
  if (fresh) {
    headers = new Headers(given ?? request.headers);
    const others = (headers.get("cookie") ?? "").split(/;\s*/).filter((c) => c && !c.startsWith(`${DEVICE_COOKIE}=`));
    headers.set("cookie", [...others, `${DEVICE_COOKIE}=${fresh}`].join("; "));
  }
  const init = headers ? { request: { headers } } : undefined;
  let res: NextResponse;
  if (/^\/(vi|en)(\/|$)/.test(pathname)) res = NextResponse.next(init);
  else {
    const locale = pickLocale(request.cookies.get(LOCALE_COOKIE)?.value, request.headers.get("accept-language"));
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
    res = NextResponse.rewrite(url, init);
  }
  if (fresh) res.cookies.set(DEVICE_COOKIE, fresh, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return res;
}

export function proxy(request: NextRequest) {
  // Đường dẫn tiếng Việt cũ (QR đã in, link đã chia sẻ): chuyển hẳn sang đường dẫn mới, đổi luôn tên query.
  if (request.method === "GET" || request.method === "HEAD") {
    const moved = legacyRedirect(request.nextUrl.pathname, request.nextUrl.search);
    if (moved) return NextResponse.redirect(new URL(moved, request.url), 308);
  }
  // Bỏ tiền tố ngôn ngữ (nếu có) trước khi xét trang công khai, đăng nhập.
  const pathname = request.nextUrl.pathname.replace(/^\/(vi|en)(?=\/|$)/, "") || "/";
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return localized(request);
  if (!request.cookies.has("meal_session")) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  // Đường dẫn đang mở, để trang báo đúng màn khi tài khoản không có quyền (session.ts, PATH_HEADER).
  const headers = new Headers(request.headers);
  headers.set("x-duong-dan", pathname);
  return localized(request, headers);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
