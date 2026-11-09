import "server-only";
import { refresh } from "next/cache";
import { ZodError } from "zod";
import { OrderError } from "./errors";

export type ActionState = {
  ok: boolean;
  message: string;
  /** Lỗi theo dòng khi nhập file Excel. */
  rows?: { row: number; message: string }[];
} | null;

/** Chạy một thao tác, đổi lỗi nghiệp vụ thành thông báo tiếng Việt, rồi làm mới trang. */
export async function runAction(fn: () => Promise<string>): Promise<ActionState> {
  try {
    const message = await fn();
    refresh();
    return { ok: true, message };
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
