import "server-only";
import { refresh } from "next/cache";
import { ZodError } from "zod";
import { OrderError } from "./errors";

export type ActionState = {
  ok: boolean;
  message: string;
  /** Lỗi theo dòng khi nhập file Excel. */
  rows?: { row: number; message: string }[];
  /** Thành công thì chuyển sang trang này (ví dụ quay về chi tiết phòng). */
  href?: string;
  /** Dữ liệu form để hoàn tác (thông báo có nút "Hoàn tác" gọi action hoàn tác của NoticeArea). */
  undo?: Record<string, string>;
} | null;

export type ActionOutcome = string | { message: string; href?: string; undo?: Record<string, string> };

/** Chạy một thao tác, đổi lỗi nghiệp vụ thành thông báo tiếng Việt, rồi làm mới trang. */
export async function runAction(fn: () => Promise<ActionOutcome>): Promise<ActionState> {
  try {
    const out = await fn();
    refresh();
    return typeof out === "string" ? { ok: true, message: out } : { ok: true, ...out };
  } catch (e) {
    if (e instanceof OrderError) {
      const rows = (e.details as { errors?: { row: number; message: string }[] } | undefined)?.errors;
      return { ok: false, message: e.message, rows };
    }
    if (e instanceof ZodError) {
      return { ok: false, message: e.issues.map((i) => i.message).join("; ") };
    }
    throw e;
  }
}
