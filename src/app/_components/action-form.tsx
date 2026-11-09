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
          className={`fixed inset-x-4 bottom-4 z-10 mx-auto flex max-w-xl items-start gap-3 rounded-xl border p-4 text-[15px] shadow-lg ${
            notice.ok ? "border-ok/40 bg-ok-soft text-ink" : "border-danger/40 bg-danger-soft text-danger"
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
        // Kèm nút đã bấm (name/value) để action biết người dùng chọn thao tác nào.
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => formAction(data));
      }}
    >
      <PendingContext value={pending}>{children}</PendingContext>
      {state && !toPage && (
        <div
          role={state.ok ? "status" : "alert"}
          className={`basis-full text-sm ${state.ok ? "text-ok" : "text-danger"}`}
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
  className,
  name,
  value,
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger";
  pendingText?: string;
  className?: string;
  /** Dùng khi một form có nhiều nút gửi (ví dụ Kiểm tra / Đăng). */
  name?: string;
  value?: string;
}) {
  const pending = use(PendingContext);
  const styles = {
    primary: "bg-primary text-white hover:bg-primary-hover",
    secondary: "border border-line bg-surface text-ink hover:bg-soft",
    danger: "border border-danger text-danger bg-surface hover:bg-danger-soft",
  }[variant];
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      className={`min-h-11 rounded-lg px-4 text-[15px] font-semibold disabled:opacity-50 ${styles} ${className ?? ""}`}
    >
      {pending ? pendingText : children}
    </button>
  );
}
