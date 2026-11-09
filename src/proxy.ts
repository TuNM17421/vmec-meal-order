import { NextResponse, type NextRequest } from "next/server";

// Kiểm tra sớm: chưa có cookie phiên thì chuyển sang trang đăng nhập.
// Đây chỉ là bước lạc quan; quyền thật được kiểm tra trong requireStaff() ở từng trang và action.
const PUBLIC_PATHS = ["/dang-nhap", "/anh-mon"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();
  if (!request.cookies.has("meal_session")) {
    return NextResponse.redirect(new URL("/dang-nhap", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
