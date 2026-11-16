import { NextResponse, type NextRequest } from "next/server";

// Kiểm tra sớm: chưa có cookie phiên thì chuyển sang trang đăng nhập.
// Đây chỉ là bước lạc quan; quyền thật được kiểm tra trong requireStaff() ở từng trang và action.
// /phong: trang QR của người bệnh, kiểm tra bằng mã 4 số và phiên riêng (patient-session.ts).
const PUBLIC_PATHS = ["/dang-nhap", "/anh-mon", "/phong"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (!request.cookies.has("meal_session")) {
    return NextResponse.redirect(new URL("/dang-nhap", request.url));
  }
  // Đường dẫn đang mở, để trang báo đúng màn khi tài khoản không có quyền (session.ts, PATH_HEADER).
  const headers = new Headers(request.headers);
  headers.set("x-duong-dan", pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
