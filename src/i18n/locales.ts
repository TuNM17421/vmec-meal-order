// Ngôn ngữ giao diện. Dữ liệu người dùng nhập (tên món, phòng, khoa…) giữ nguyên như lúc nhập.
export const LOCALES = ["vi", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "vi";
/** Cookie lưu lựa chọn ngôn ngữ trên từng máy (1 năm). */
export const LOCALE_COOKIE = "ngon_ngu";

export function isLocale(v: unknown): v is Locale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/** Chưa chọn thì theo ngôn ngữ trình duyệt: ưu tiên tiếng Anh thì ra tiếng Anh, còn lại tiếng Việt. */
export function pickLocale(cookie: string | undefined, acceptLanguage: string | null): Locale {
  if (isLocale(cookie)) return cookie;
  const first = acceptLanguage
    ?.split(",")
    .map((p) => p.split(";")[0].trim().toLowerCase())
    .find((p) => p.startsWith("vi") || p.startsWith("en"));
  return first?.startsWith("en") ? "en" : DEFAULT_LOCALE;
}
