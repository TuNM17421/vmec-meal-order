import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE, pickLocale } from "@/i18n/locales";

// Kiểm tra sớm: chưa có cookie phiên thì chuyển sang trang đăng nhập.
// Đây chỉ là bước lạc quan; quyền thật được kiểm tra trong requireStaff() ở từng trang và action.
// /phong: trang QR của người bệnh, kiểm tra bằng mã 4 số và phiên riêng (patient-session.ts).
const PUBLIC_PATHS = ["/dang-nhap", "/anh-mon", "/phong"];

/**
 * Ngôn ngữ không nằm trên đường dẫn (mã QR đã in vẫn dùng được): /x chạy ngầm trang /vi/x hoặc /en/x theo cookie
 * ngon_ngu, chưa chọn thì theo trình duyệt. Viết lại ở đây (không dùng rewrites trong next.config) để giữ nguyên
 * query: rewrites của next.config báo query rỗng cho bộ định tuyến phía trình duyệt, nên bấm Link chỉ đổi query
 * (?phong=…, ?loc=…) thì trình duyệt dùng lại trang cũ trong bộ nhớ đệm và màn không đổi.
 * Dùng request.nextUrl.clone() để cùng origin với yêu cầu (chạy "next start -H 127.0.0.1" vẫn là rewrite nội bộ).
 */
function localized(request: NextRequest, headers?: Headers) {
  const { pathname } = request.nextUrl;
  const init = headers ? { request: { headers } } : undefined;
  if (/^\/(vi|en)(\/|$)/.test(pathname)) return NextResponse.next(init);
  const locale = pickLocale(request.cookies.get(LOCALE_COOKIE)?.value, request.headers.get("accept-language"));
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  return NextResponse.rewrite(url, init);
}

export function proxy(request: NextRequest) {
  // Bỏ tiền tố ngôn ngữ (nếu có) trước khi xét trang công khai, đăng nhập.
  const pathname = request.nextUrl.pathname.replace(/^\/(vi|en)(?=\/|$)/, "") || "/";
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return localized(request);
  if (!request.cookies.has("meal_session")) {
    return NextResponse.redirect(new URL("/dang-nhap", request.url));
  }
  // Đường dẫn đang mở, để trang báo đúng màn khi tài khoản không có quyền (session.ts, PATH_HEADER).
  const headers = new Headers(request.headers);
  headers.set("x-duong-dan", pathname);
  return localized(request, headers);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
