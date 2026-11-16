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
  type RefObject,
} from "react";
import { useRouter } from "next/navigation";
import type { ActionState } from "@/server/action-result";
import { Icon } from "./icons";
import { AnimatedList } from "./motion";
import { useOnline } from "./sync-status";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

const PendingContext = createContext(false);
const NoticeContext = createContext<((s: NonNullable<ActionState>) => void) | null>(null);

/**
 * Thông báo nhanh ở đáy màn (ST01), cho các thao tác làm form biến mất sau khi xong
 * (ví dụ ra viện: dòng phòng đổi sang "Trống", form không còn để hiện kết quả).
 * Thành công tự ẩn sau 4 giây; lỗi giữ tới khi bấm Đóng.
 */
export function NoticeArea({ children, undo }: { children: ReactNode; undo?: Action }) {
  const [notice, setNotice] = useState<NonNullable<ActionState> | null>(null);
  const [undoing, setUndoing] = useState(false);
  useEffect(() => {
    if (!notice?.ok) return;
    // Có nút Hoàn tác thì để lâu hơn một chút cho kịp bấm.
    const t = setTimeout(() => setNotice(null), notice.undo ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [notice]);
  const runUndo = (fields: Record<string, string>) => {
    if (!undo || undoing) return;
    const data = new FormData();
    for (const [k, v] of Object.entries(fields)) data.set(k, v);
    setUndoing(true);
    startTransition(async () => {
      const r = await undo(null, data);
      setUndoing(false);
      setNotice(r ? { ...r, message: r.ok ? "Đã hoàn tác" : r.message } : null);
    });
  };
  return (
    <NoticeContext value={setNotice}>
      {children}
      <AnimatedList as="div" className="pointer-events-none fixed inset-x-4 bottom-5 z-30 mx-auto max-w-xl">
      {notice && (
        <div
          key={notice.message}
          role={notice.ok ? "status" : "alert"}
          className={`pointer-events-auto flex min-h-14 items-center gap-3 rounded-[14px] px-4 py-3 text-[15px] text-white shadow-[0_8px_20px_rgba(28,42,56,.25)] ${
            notice.ok ? "bg-ink" : "bg-[#7A1A14]"
          }`}
        >
          <span className={notice.ok ? "text-[#81C995]" : ""}>
            <Icon name={notice.ok ? "check" : "warn"} />
          </span>
          <p className="flex-1">{notice.message}</p>
          {notice.ok && notice.undo && undo && (
            <button type="button" disabled={undoing} onClick={() => runUndo(notice.undo!)} className="min-h-11 px-1 font-bold text-[#8AB4F8]">
              {undoing ? "Đang hoàn tác…" : "Hoàn tác"}
            </button>
          )}
          <button
            type="button"
            onClick={() => setNotice(null)}
            className={`min-h-11 font-bold ${notice.ok ? "text-[#8AB4F8]" : "text-white"}`}
          >
            Đóng
          </button>
        </div>
      )}
      </AnimatedList>
    </NoticeContext>
  );
}

/** Đẩy một thông báo lên vùng thông báo chung (khi gọi action không qua ActionForm). */
export function useNotice() {
  return use(NoticeContext);
}

export type Confirm = {
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Dòng nhắc dưới cùng; mặc định "Không hoàn tác được. Bếp nhận ngay." */
  note?: string;
  /** Tấm trượt từ đáy màn (trang người bệnh trên điện thoại), nút xếp dọc, nút chính trên. */
  sheet?: boolean;
};

/** Hộp hỏi lại trước thao tác không hoàn tác được (ST01). */
function ConfirmDialog({
  confirm,
  dialogRef,
  onConfirm,
}: {
  confirm: Confirm;
  dialogRef: RefObject<HTMLDialogElement | null>;
  onConfirm: () => void;
}) {
  const ok = (cls: string) => (
    <button
      type="button"
      className={`btn ${confirm.danger === false ? "btn-pri" : "btn-danger"} ${cls}`}
      onClick={() => {
        dialogRef.current?.close();
        onConfirm();
      }}
    >
      {confirm.confirmLabel}
    </button>
  );
  if (confirm.sheet) {
    return (
      <dialog
        ref={dialogRef}
        aria-label={confirm.title}
        className="mx-auto mt-auto mb-0 w-full max-w-[480px] rounded-t-[20px] bg-surface p-5 pb-6 text-ink backdrop:bg-[rgba(28,42,56,.45)]"
      >
        <div className="flex flex-col gap-3.5">
          <span aria-hidden className="h-[5px] w-11 self-center rounded bg-line" />
          <h2 className="text-xl font-semibold">{confirm.title}</h2>
          {confirm.body}
          <span className="meta">{confirm.note ?? "Không hoàn tác được. Bếp nhận ngay."}</span>
          {ok("min-h-14 w-full")}
          <button type="button" className="btn btn-ghost w-full" onClick={() => dialogRef.current?.close()}>
            {confirm.cancelLabel ?? "Giữ lại"}
          </button>
        </div>
      </dialog>
    );
  }
  return (
    <dialog
      ref={dialogRef}
      aria-label={confirm.title}
      className="m-auto w-[460px] max-w-[calc(100vw-32px)] rounded-[18px] bg-surface p-6 text-ink shadow-[0_12px_32px_rgba(28,42,56,.25)] backdrop:bg-[rgba(28,42,56,.45)]"
    >
      <div className="flex flex-col gap-3.5">
        <h2 className="text-xl font-semibold">{confirm.title}</h2>
        {confirm.body}
        <span className="meta">{confirm.note ?? "Không hoàn tác được. Bếp nhận ngay."}</span>
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn btn-ghost" onClick={() => dialogRef.current?.close()}>
            {confirm.cancelLabel ?? "Giữ lại"}
          </button>
          <button
            type="button"
            className={`btn ${confirm.danger === false ? "btn-pri" : "btn-danger"}`}
            onClick={() => {
              dialogRef.current?.close();
              onConfirm();
            }}
          >
            {confirm.confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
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
  confirm,
  notice = "inline",
  onSuccess,
  id,
  validate,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  /** Hỏi lại trước khi gửi, dùng cho thao tác không hoàn tác được (hủy bữa, ra viện). */
  confirm?: Confirm;
  /** Gọi sau khi action báo thành công (ví dụ đóng hộp thoại, kiểm tra lại file). */
  onSuccess?: () => void;
  id?: string;
  /**
   * Kiểm tra trước khi gửi (trả false thì không gửi). Có validate thì tắt bóng thoại của trình duyệt
   * để form tự báo lỗi tiếng Việt ngay dưới ô.
   */
  validate?: (data: FormData) => boolean;
  /** "page": hiện kết quả ở vùng thông báo chung (cần NoticeArea bao ngoài). */
  notice?: "inline" | "page";
}) {
  const setNotice = use(NoticeContext);
  const toPage = notice === "page" && !!setNotice;
  // Đẩy kết quả lên vùng thông báo ngay trong transition, trước khi trang làm mới
  // có thể gỡ form này đi (nếu đợi useEffect thì form đã biến mất, mất thông báo).
  const router = useRouter();
  // Chuyển trang (state.href) cũng làm ngay trong transition: trang làm mới có thể đã gỡ form này
  // (ví dụ nhận bệnh nhân xong, phòng không còn trống) nên không đợi useEffect được.
  const run: Action = async (prev, data) => {
    const result = await action(prev, data);
    if (result && toPage) setNotice(result);
    if (result?.ok && result.href) router.replace(result.href, { scroll: false });
    return result;
  };
  const [state, formAction, pending] = useActionState(run, null);
  const formRef = useRef<HTMLFormElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pendingData = useRef<FormData | null>(null);
  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
  });
  useEffect(() => {
    if (state?.ok) {
      formRef.current?.reset();
      onSuccessRef.current?.();
    }
  }, [state]);
  return (
    <form
      ref={formRef}
      id={id}
      // Giữ action để trước khi trang tải xong JS, form vẫn gửi POST tới server action
      // (không bao giờ rơi về GET đưa mật khẩu lên URL).
      action={formAction}
      className={className}
      noValidate={!!validate}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        // Kèm nút đã bấm (name/value) để action biết người dùng chọn thao tác nào.
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        if (validate && !validate(data)) return;
        if (confirm) {
          pendingData.current = data;
          dialogRef.current?.showModal();
          return;
        }
        startTransition(() => formAction(data));
      }}
    >
      {confirm && (
        <ConfirmDialog
          confirm={confirm}
          dialogRef={dialogRef}
          onConfirm={() => {
            const data = pendingData.current;
            if (data) startTransition(() => formAction(data));
          }}
        />
      )}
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
  disabled,
}: {
  children: ReactNode;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "danger";
  pendingText?: string;
  className?: string;
  /** Dùng khi một form có nhiều nút gửi (ví dụ Kiểm tra / Đăng). */
  name?: string;
  value?: string;
}) {
  const pending = use(PendingContext);
  const online = useOnline();
  const styles = { primary: "btn-pri", secondary: "btn-ghost", danger: "btn-danger" }[variant];
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending || disabled || !online}
      className={`btn ${styles} ${className ?? ""}`}
    >
      {/* Mất mạng: nút tắt và ghi rõ đang chờ, thay vì bấm rồi báo lỗi. */}
      {!online ? "Chờ có mạng" : pending ? pendingText : children}
    </button>
  );
}
