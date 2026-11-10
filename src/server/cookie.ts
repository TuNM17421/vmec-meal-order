/**
 * Cookie chỉ gửi qua HTTPS (Secure). Mặc định bật khi chạy bản production.
 * Chạy trong mạng nội bộ bằng http://<ip-máy> thì đặt COOKIE_SECURE=false trong .env,
 * vì trình duyệt bỏ cookie Secure trên http (trừ http://localhost).
 */
export function secureCookies(): boolean {
  const v = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  return process.env.NODE_ENV === "production";
}
