"use server";

import { cookies } from "next/headers";
import { isLocale, LOCALE_COOKIE } from "@/i18n/locales";
import { secureCookies } from "@/server/cookie";

/** Ghi ngôn ngữ đã chọn vào cookie của máy này (1 năm). Trang tự tải lại ở phía trình duyệt. */
export async function setLocaleAction(locale: string) {
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 365 * 24 * 3600,
    sameSite: "lax",
    secure: secureCookies(),
  });
}
