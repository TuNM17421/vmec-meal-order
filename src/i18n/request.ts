import { getRequestConfig } from "next-intl/server";
import { cookies, headers } from "next/headers";
import { lang } from "next/root-params";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, pickLocale, type Locale } from "./locales";

/** Trang và layout lấy ngôn ngữ từ đoạn [lang] (proxy.ts tự thêm); server action, route handler đọc cookie. */
async function currentLocale(): Promise<Locale> {
  try {
    const l = await lang();
    if (isLocale(l)) return l;
  } catch {
    // root-params không dùng được trong server action và route handler.
  }
  try {
    return pickLocale((await cookies()).get(LOCALE_COOKIE)?.value, (await headers()).get("accept-language"));
  } catch {
    return DEFAULT_LOCALE;
  }
}

export default getRequestConfig(async () => {
  const locale = await currentLocale();
  return {
    locale,
    timeZone: "Asia/Ho_Chi_Minh",
    messages: (await import(`../../messages/${locale}.po`)).default,
    // Câu tiếng Anh chưa dịch thì hiện câu tiếng Việt gốc, không báo lỗi (npm run i18n:check liệt kê câu thiếu).
    onError(error) {
      if (error.code === "MISSING_MESSAGE") return;
      console.error(error);
    },
  };
});
