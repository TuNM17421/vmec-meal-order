import "server-only";
import { refresh } from "next/cache";
import { ZodError } from "zod";
import { getLocale } from "next-intl/server";
import { OrderError } from "./errors";
import { tr } from "@/i18n/server-text";

export type ActionState = {
  ok: boolean;
  message: string;
  /** Lỗi theo dòng khi nhập file Excel. */
  rows?: { row: number; message: string }[];
  /** Thành công thì chuyển sang trang này (ví dụ quay về chi tiết phòng). */
  href?: string;
  /** Dữ liệu form để hoàn tác (thông báo có nút "Hoàn tác" gọi action hoàn tác của NoticeArea). */
  undo?: Record<string, string>;
  /** Mật khẩu tạm vừa sinh: hiện trong hộp thoại giữa màn, chỉ đóng bằng "Tôi đã ghi lại". */
  secret?: { username: string; password: string };
  /** Ô gây lỗi (thuộc tính name), để form tô đỏ, đặt con trỏ và hiện lỗi ngay dưới ô. */
  field?: string;
} | null;

export type ActionOutcome = string | { message: string; href?: string; undo?: Record<string, string>; secret?: { username: string; password: string } };

/**
 * Chạy một thao tác, đổi lỗi nghiệp vụ thành thông báo, rồi làm mới trang.
 * Câu từ src/server (tiếng Việt) được dịch theo ngôn ngữ đang chọn (i18n/server-text.ts).
 */
export async function runAction(fn: () => Promise<ActionOutcome>): Promise<ActionState> {
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  try {
    const out = await fn();
    refresh();
    return typeof out === "string" ? { ok: true, message: x(out) } : { ok: true, ...out, message: x(out.message) };
  } catch (e) {
    if (e instanceof OrderError) {
      const d = e.details as { errors?: { row: number; message: string }[]; field?: string } | undefined;
      return { ok: false, message: x(e.message), rows: d?.errors?.map((r) => ({ ...r, message: x(r.message) })), field: d?.field };
    }
    if (e instanceof ZodError) {
      return { ok: false, message: e.issues.map((i) => x(i.message)).join("; ") };
    }
    throw e;
  }
}
