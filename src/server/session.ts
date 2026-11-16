import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { canAccess, findSession, type Area, type Staff } from "./auth";
import { secureCookies } from "./cookie";

export const SESSION_COOKIE = "meal_session";
/** proxy.ts gắn đường dẫn đang mở vào header này để requireStaff biết màn nào bị chặn. */
export const PATH_HEADER = "x-duong-dan";
export const CHANGE_PASSWORD_PATH = "/doi-mat-khau";

/** Nhân viên đang đăng nhập, hoặc null. Đọc cookie nên phải nằm trong <Suspense>. */
export async function currentStaff(): Promise<Staff | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return findSession(db, { token });
}

/**
 * Lớp kiểm tra quyền dùng ở MỌI trang và MỌI server action.
 * proxy.ts chỉ chuyển hướng sớm khi thiếu cookie, không thay được bước này.
 */
export async function requireStaff(area: Area = "any"): Promise<Staff> {
  const staff = await currentStaff();
  if (!staff) redirect("/dang-nhap");
  // Mật khẩu tạm: chưa đổi thì chỉ vào được màn Đổi mật khẩu.
  if (staff.mustChangePassword && (await headers()).get(PATH_HEADER) !== CHANGE_PASSWORD_PATH) redirect(CHANGE_PASSWORD_PATH);
  if (!canAccess(staff.role, area)) {
    // Về Trang chủ kèm màn vừa bị chặn, để Trang chủ báo "Tài khoản … không mở được màn …".
    const path = (await headers()).get(PATH_HEADER);
    redirect(path && path.startsWith("/") && path !== "/" ? `/?khong-mo=${encodeURIComponent(path)}` : "/");
  }
  return staff;
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    // Qua Cloudflare Tunnel (https) dùng bản production; khi chạy npm run dev trên localhost thì http.
    secure: secureCookies(),
    path: "/",
    expires: expiresAt,
  });
}

export async function readSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}
