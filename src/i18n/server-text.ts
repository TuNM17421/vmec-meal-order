// Dịch câu chữ sinh ra trong src/server (nhãn cố định, thông báo lỗi, tóm tắt) khi hiển thị bằng tiếng Anh.
// Mã nghiệp vụ trong src/server giữ tiếng Việt (bài kiểm thử dựa vào đó); giao diện gọi tr(locale, câu) lúc hiển thị.
// Câu nào chưa có trong bảng thì giữ nguyên tiếng Việt, không lỗi.
import type { Locale } from "./locales";
import { EXACT, PATTERNS } from "./server-text-en";

export function tr(locale: Locale | string, s: string): string;
export function tr(locale: Locale | string, s: string | null | undefined): string | null | undefined;
export function tr(locale: Locale | string, s: string | null | undefined) {
  if (locale !== "en" || !s) return s;
  const exact = EXACT[s];
  if (exact !== undefined) return exact;
  for (const [re, en] of PATTERNS) {
    const m = s.match(re);
    if (m) return en.replace(/\$(\d)/g, (_, i: string) => tr(locale, m[Number(i)] ?? ""));
  }
  // Danh sách nối bằng "; " (vd. tóm tắt đổi giờ chốt): dịch từng phần.
  if (s.includes("; ")) return s.split("; ").map((x) => tr(locale, x)).join("; ");
  return s;
}

