// Mã máy: chuỗi ngẫu nhiên lưu trong cookie (1 năm), để màn hình biết thay đổi nào do chính máy mình vừa lưu.
// Dùng mã máy, không dùng tài khoản: Phục vụ phòng có thể dùng chung một tài khoản trên hai máy tính bảng.

import { cookies } from "next/headers";

export const DEVICE_COOKIE = "may";
export const DEVICE_RE = /^[A-Za-z0-9_-]{16,40}$/;

export function newDeviceId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Mã máy của yêu cầu đang chạy (server action, route); ngoài yêu cầu (kiểm thử, seed, job) là null. */
export async function currentDevice(): Promise<string | null> {
  try {
    const v = (await cookies()).get(DEVICE_COOKIE)?.value;
    return v && DEVICE_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}
