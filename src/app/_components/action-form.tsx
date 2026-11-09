"use client";

import {
  createContext,
  startTransition,
  use,
  useActionState,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ActionState } from "@/server/action-result";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

const PendingContext = createContext(false);
const NoticeContext = createContext<((s: NonNullable<ActionState>) => void) | null>(null);

/**
 * Vùng thông báo chung của trang, cho các thao tác làm form biến mất sau khi xong
 * (ví dụ ra viện: dòng phòng đổi sang "Trống", form ra viện không còn để hiện kết quả).
 */
export function NoticeArea({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<NonNullable<ActionState> | null>(null);
  return (
    <NoticeContext value={setNotice}>
      {children}
      {notice && (
        <div
          role={notice.ok ? "status" : "alert"}
          className={`fixed inset-x-4 bottom-4 z-10 mx-auto flex max-w-xl items-start gap-3 rounded-xl border p-4 text-sm shadow-lg ${
            notice.ok
              ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100"
              : "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100"
          }`}
        >
          <p className="flex-1">{notice.message}</p>
          <button type="button" onClick={() => setNotice(null)} className="font-medium underline-offset-4 hover:underline">
            Đóng
          </button>
        </div>
      )}
    </NoticeContext>
  );
}

/**
 * Form gọi server action, hiện thông báo kết quả ngay bên dưới.
 * Gửi bằng startTransition thay vì thuộc tính action của form để khi báo lỗi
 * React không xóa những gì người dùng vừa nhập; chỉ xóa khi lưu thành công.
 */
export function ActionForm({
  action,
  children,
  className,
  confirmText,
  notice = "inline",
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  /** Hỏi lại trước khi gửi, dùng cho thao tác như ra viện. */
  confirmText?: string;
  /** "page": hiện kết quả ở vùng thông báo chung (cần NoticeArea bao ngoài). */
  notice?: "inline" | "page";
}) {
  const setNotice = use(NoticeContext);
  const toPage = notice === "page" && !!setNotice;
  // Đẩy kết quả lên vùng thông báo ngay trong transition, trước khi trang làm mới
  // có thể gỡ form này đi (nếu đợi useEffect thì form đã biến mất, mất thông báo).
  const run: Action = toPage
    ? async (prev, data) => {
        const result = await action(prev, data);
        if (result) setNotice(result);
        return result;
      }
    : action;
  const [state, formAction, pending] = useActionState(run, null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);
  return (
    <form
      ref={formRef}
      // Giữ action để trước khi trang tải xong JS, form vẫn gửi POST tới server action
      // (không bao giờ rơi về GET đưa mật khẩu lên URL).
      action={formAction}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        if (confirmText && !window.confirm(confirmText)) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <PendingContext value={pending}>{children}</PendingContext>
      {state && !toPage && (
        <div
          role={state.ok ? "status" : "alert"}
          className={`basis-full text-sm ${state.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}
        >
          <p>{state.message}</p>
          {state.rows && state.rows.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {state.rows.slice(0, 30).map((r, i) => (
                <li key={i}>{r.row > 0 ? `Dòng ${r.row}: ` : ""}{r.message}</li>
              ))}
              {state.rows.length > 30 && <li>…và {state.rows.length - 30} lỗi khác</li>}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  pendingText = "Đang lưu…",
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger";
  pendingText?: string;
}) {
  const pending = use(PendingContext);
  const styles = {
    primary: "bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900",
    secondary: "border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800",
    danger: "border border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-400",
  }[variant];
  return (
    <button
      type="submit"
      disabled={pending}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${styles}`}
    >
      {pending ? pendingText : children}
    </button>
  );
}
