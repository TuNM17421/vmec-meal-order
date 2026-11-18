"use client";

import {
  createContext,
  useCallback,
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
import { useExtracted, useLocale } from "next-intl";
import type { ActionState } from "@/server/action-result";
import { Icon } from "./icons";
import { AnimatedList } from "./motion";
import { useOnline } from "./sync-status";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

const PendingContext = createContext(false);
/** Lỗi của một ô trong form đang gửi (state.field), để FieldMessage hiện ngay dưới ô đó. */
const FieldContext = createContext<{ field: string; message: string } | null>(null);
const NoticeContext = createContext<((s: NonNullable<ActionState>) => void) | null>(null);

/**
 * Thông báo nhanh ở đáy màn (ST01), cho các thao tác làm form biến mất sau khi xong
 * (ví dụ ra viện: dòng phòng đổi sang "Trống", form không còn để hiện kết quả).
 * Thành công tự ẩn sau 4 giây; lỗi giữ tới khi bấm Đóng.
 */
export function NoticeArea({ children, undo }: { children: ReactNode; undo?: Action }) {
  const t = useExtracted();
  const [notice, setNotice] = useState<NonNullable<ActionState> | null>(null);
  const [undoing, setUndoing] = useState(false);
  useEffect(() => {
    if (!notice?.ok || notice.secret) return;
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
      setNotice(r ? { ...r, message: r.ok ? t("Đã hoàn tác") : r.message } : null);
    });
  };
  return (
    <NoticeContext value={setNotice}>
      {children}
      {notice?.secret && <SecretDialog key={notice.secret.password} secret={notice.secret} onDone={() => setNotice({ ok: true, message: notice.message })} />}
      <AnimatedList as="div" className="pointer-events-none fixed inset-x-4 bottom-5 z-30 mx-auto max-w-xl">
      {notice && !notice.secret && (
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
              {undoing ? t("Đang hoàn tác…") : t("Hoàn tác")}
            </button>
          )}
          <button
            type="button"
            onClick={() => setNotice(null)}
            className={`min-h-11 font-bold ${notice.ok ? "text-[#8AB4F8]" : "text-white"}`}
          >
            {t("Đóng")}
          </button>
        </div>
      )}
      </AnimatedList>
    </NoticeContext>
  );
}

/**
 * Mật khẩu tạm (tạo tài khoản, đặt lại): hộp thoại giữa màn, chữ to đơn cách, có nút Sao chép.
 * Không đóng bằng Esc hay bấm ra ngoài, chỉ bằng "Tôi đã ghi lại", vì mật khẩu chỉ hiện một lần.
 */
function SecretDialog({ secret, onDone }: { secret: { username: string; password: string }; onDone: () => void }) {
  const t = useExtracted();
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="secret-title"
      onCancel={(e) => e.preventDefault()}
      className="m-auto w-[480px] max-w-[calc(100vw-32px)] rounded-[18px] bg-surface p-6 text-ink shadow-[0_12px_32px_rgba(28,42,56,.25)] backdrop:bg-[rgba(28,42,56,.55)]"
    >
      <div className="flex flex-col gap-4">
        <h2 id="secret-title" className="flex items-center gap-2.5 text-xl font-semibold">
          <span className="text-primary">
            <Icon name="key" />
          </span>
          {t("Mật khẩu tạm")}
        </h2>
        <div className="flex flex-col gap-1">
          <span className="meta">{t("Tên đăng nhập")}</span>
          <b className="font-mono text-xl">{secret.username}</b>
        </div>
        <div className="flex flex-col gap-1">
          <span className="meta">{t("Mật khẩu tạm")}</span>
          <div className="flex items-center gap-2.5 rounded-xl border-[1.5px] border-line bg-ground px-4 py-3">
            <output aria-live="polite" className="flex-1 font-mono text-[30px] leading-9 font-semibold tracking-[0.12em] select-all">
              {secret.password}
            </output>
            <button
              type="button"
              className="btn btn-ghost btn-sm min-h-11"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret.password);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? t("Đã sao chép") : t("Sao chép")}
            </button>
          </div>
        </div>
        <p className="text-[15px]">
          {t.rich("Mật khẩu chỉ hiện <b>một lần</b>. Đưa trực tiếp cho người dùng; lần đăng nhập đầu họ phải đổi sang mật khẩu của mình.", { b: (c) => <b>{c}</b> })}
        </p>
        <button
          type="button"
          className="btn btn-pri min-h-14 w-full"
          onClick={() => {
            ref.current?.close();
            onDone();
          }}
        >
          {t("Tôi đã ghi lại")}
        </button>
      </div>
    </dialog>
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
  const t = useExtracted();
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
          <span className="meta">{confirm.note ?? t("Không hoàn tác được. Bếp nhận ngay.")}</span>
          {ok("min-h-14 w-full")}
          <button type="button" className="btn btn-ghost w-full" onClick={() => dialogRef.current?.close()}>
            {confirm.cancelLabel ?? t("Giữ lại")}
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
        <span className="meta">{confirm.note ?? t("Không hoàn tác được. Bếp nhận ngay.")}</span>
        <div className="flex justify-end gap-2.5">
          <button type="button" className="btn btn-ghost" onClick={() => dialogRef.current?.close()}>
            {confirm.cancelLabel ?? t("Giữ lại")}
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
  const t = useExtracted();
  const locale = useLocale();
  const invalidText: InvalidText = {
    choose: (label) => (label ? t("Chưa chọn {label}", { label: lower(label, locale) }) : t("Chưa chọn ô này")),
    enter: (label) => (label ? t("Chưa nhập {label}", { label: lower(label, locale) }) : t("Chưa nhập ô này")),
    tooShort: (name, n) => t("{name} cần ít nhất {n, number} ký tự", { name, n }),
    tooLong: (name, n) => t("{name} tối đa {n, number} ký tự", { name, n }),
    pattern: (name) => t("{name} chưa đúng dạng", { name }),
    range: (name, min, max) => t("{name} từ {min} đến {max}", { name, min, max }),
    wrong: (name) => t("{name} chưa đúng", { name }),
    thisField: t("Ô này"),
  };
  const setNotice = use(NoticeContext);
  const toPage = notice === "page" && !!setNotice;
  // Đẩy kết quả lên vùng thông báo ngay trong transition, trước khi trang làm mới
  // có thể gỡ form này đi (nếu đợi useEffect thì form đã biến mất, mất thông báo).
  const router = useRouter();
  // Chuyển trang (state.href) cũng làm ngay trong transition: trang làm mới có thể đã gỡ form này
  // (ví dụ nhận bệnh nhân xong, phòng không còn trống) nên không đợi useEffect được.
  const formRef = useRef<HTMLFormElement>(null);
  // Lỗi gắn với một ô (máy chủ trả state.field, hoặc kiểm tra trên máy): tô đỏ, đặt con trỏ vào ô,
  // hiện lỗi dưới ô nếu có FieldMessage cho ô đó (không thì ở dòng thông báo cuối form); gõ lại thì bỏ.
  const [fieldErr, setFieldErr] = useState<{ field: string; message: string } | null>(null);
  const [fieldShown, setFieldShown] = useState(false);
  const clearRef = useRef<(() => void) | null>(null);
  const markField = useCallback((f: { field: string; message: string } | null) => {
    clearRef.current?.();
    clearRef.current = null;
    setFieldErr(f);
    const form = formRef.current;
    if (!f || !form) return;
    setFieldShown(!!form.querySelector(`[data-field-msg="${CSS.escape(f.field)}"]`));
    const els = [...form.querySelectorAll<HTMLInputElement>(`[name="${CSS.escape(f.field)}"]`)];
    if (!els.length) return;
    for (const el of els) el.setAttribute("aria-invalid", "true");
    els[0].focus();
    const clear = () => {
      for (const el of els) {
        el.removeAttribute("aria-invalid");
        el.removeEventListener("input", clear);
      }
      setFieldErr(null);
    };
    for (const el of els) el.addEventListener("input", clear);
    clearRef.current = clear;
  }, []);
  const run: Action = async (prev, data) => {
    const result = await action(prev, data);
    markField(result && !result.ok && result.field ? { field: result.field, message: result.message } : null);
    // Mật khẩu tạm luôn lên hộp thoại chung: form có thể bị gỡ ngay sau đó (chuyển sang tài khoản vừa tạo).
    if (result && (toPage || (result.secret && setNotice))) setNotice!(result);
    if (result?.ok && result.href) router.replace(result.href, { scroll: false });
    return result;
  };
  const [state, formAction, pending] = useActionState(run, null);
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
      // Tự kiểm tra và báo lỗi tiếng Việt ngay dưới ô, không dùng bóng thoại (tiếng Anh) của trình duyệt.
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const bad = firstInvalid(e.currentTarget, invalidText);
        if (bad) return markField(bad);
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
      <PendingContext value={pending}>
        <FieldContext value={fieldErr}>{children}</FieldContext>
      </PendingContext>
      {fieldErr && !fieldShown && (
        <p role="alert" className="basis-full text-sm text-danger">
          {fieldErr.message}
        </p>
      )}
      {state && !toPage && !state.secret && !(state.field && !state.ok) && !(fieldErr && !fieldShown) && (
        <div
          role={state.ok ? "status" : "alert"}
          className={`basis-full text-sm ${state.ok ? "text-ok" : "text-danger"}`}
        >
          <p>{state.message}</p>
          {state.rows && state.rows.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {state.rows.slice(0, 30).map((r, i) => (
                <li key={i}>{r.row > 0 ? `${t("Dòng {n}", { n: String(r.row) })}: ` : ""}{r.message}</li>
              ))}
              {state.rows.length > 30 && <li>{t("…và {n, number} lỗi khác", { n: state.rows.length - 30 })}</li>}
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
  pendingText,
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
  const t = useExtracted();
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
      {!online ? t("Chờ có mạng") : pending ? (pendingText ?? t("Đang lưu…")) : children}
    </button>
  );
}

/** Lỗi của ô `name` khi máy chủ trả về lỗi gắn với ô đó (đặt ngay dưới ô, trong ActionForm). */
export function FieldMessage({ name }: { name: string }) {
  const err = use(FieldContext);
  const on = err?.field === name;
  return (
    <span data-field-msg={name} role={on ? "alert" : undefined} hidden={!on} className="flex items-center gap-1.5 text-sm font-medium text-danger">
      {on && <Icon name="warn" size={18} />}
      {on && err.message}
    </span>
  );
}

/** Nhãn của ô để ghép vào câu lỗi: aria-label, chữ đầu trong <label>, hoặc <legend> của nhóm. */
function fieldLabel(el: HTMLInputElement): string {
  const t =
    el.getAttribute("aria-label") ??
    el.closest("label")?.querySelector("span")?.textContent ??
    el.closest("fieldset")?.querySelector("legend")?.textContent ??
    "";
  return t.trim();
}

/** Chữ đầu viết thường để ghép giữa câu ("Chưa nhập họ tên"); tiếng Anh giữ nguyên chữ hoa của nhãn. */
const lower = (s: string, locale: string) => (locale === "en" ? s : s.charAt(0).toLocaleLowerCase("vi") + s.slice(1));

type InvalidText = {
  choose: (label: string) => string;
  enter: (label: string) => string;
  tooShort: (name: string, n: number) => string;
  tooLong: (name: string, n: number) => string;
  pattern: (name: string) => string;
  range: (name: string, min: string, max: string) => string;
  wrong: (name: string) => string;
  thisField: string;
};

/** Ô sai đầu tiên trong form, kèm câu lỗi tiếng Việt theo kiểu lỗi. */
function firstInvalid(form: HTMLFormElement, x: InvalidText): { field: string; message: string } | null {
  for (const node of Array.from(form.elements)) {
    const el = node as HTMLInputElement;
    if (!el.name || !el.validity || el.validity.valid || el.disabled) continue;
    const label = fieldLabel(el);
    const v = el.validity;
    const name = label || x.thisField;
    const message = v.valueMissing
      ? el.type === "radio" || el.type === "checkbox" || el.tagName === "SELECT"
        ? x.choose(label)
        : x.enter(label)
      : v.tooShort
        ? x.tooShort(name, el.minLength)
        : v.tooLong
          ? x.tooLong(name, el.maxLength)
          : v.patternMismatch
            ? el.title || x.pattern(name)
            : v.rangeUnderflow || v.rangeOverflow
              ? x.range(name, el.min, el.max)
              : x.wrong(name);
    return { field: el.name, message };
  }
  return null;
}
