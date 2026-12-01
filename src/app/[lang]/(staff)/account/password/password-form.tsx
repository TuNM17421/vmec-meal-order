"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FieldError, PasswordInput } from "@/app/[lang]/_components/password-input";
import { Icon } from "@/app/[lang]/_components/icons";
import { changePasswordAction, type PasswordField, type PasswordState } from "./actions";
import { useExtracted } from "next-intl";


/** Đổi mật khẩu: lỗi hiện ngay dưới ô liên quan và tô đỏ ô đó, mỗi ô có nút hiện mật khẩu. */
export function PasswordForm({ username, min, forced }: { username: string; min: number; forced?: boolean }) {
  const t = useExtracted();
  const LABEL: Record<PasswordField, string> = { current: t("Mật khẩu đang dùng"), next: t("Mật khẩu mới"), confirm: t("Nhập lại mật khẩu mới") };
  const [state, formAction, pending] = useActionState<PasswordState, FormData>(changePasswordAction, null);
  const [local, setLocal] = useState<{ field: PasswordField; message: string } | null>(null);
  const [cleared, setCleared] = useState<PasswordState>(null);
  const server = state && !state.ok && state !== cleared && state.field ? { field: state.field, message: state.message } : null;
  const err = local ?? server;
  const router = useRouter();
  useEffect(() => {
    if (state?.ok && state.href) router.replace(state.href);
  }, [state, router]);

  function check(d: FormData): { field: PasswordField; message: string } | null {
    const v = (k: PasswordField) => String(d.get(k) ?? "");
    if (!v("current")) return { field: "current", message: t("Chưa nhập mật khẩu đang dùng") };
    if (!v("next")) return { field: "next", message: t("Chưa nhập mật khẩu mới") };
    if (v("next").length < min) return { field: "next", message: t("Mật khẩu mới cần ít nhất {n, number} ký tự", { n: min }) };
    if (v("next") === v("current")) return { field: "next", message: t("Mật khẩu mới phải khác mật khẩu đang dùng") };
    if (v("confirm") !== v("next")) return { field: "confirm", message: t("Hai ô mật khẩu mới chưa giống nhau") };
    return null;
  }

  return (
    <form
      action={formAction}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const d = new FormData(e.currentTarget);
        const bad = check(d);
        setLocal(bad);
        if (bad) {
          e.currentTarget.querySelector<HTMLInputElement>(`[name=${bad.field}]`)?.focus();
          return;
        }
        startTransition(() => formAction(d));
      }}
      className="card flex w-full max-w-[440px] flex-col gap-4 self-start p-6"
    >
      {forced && !state?.ok && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-d-dtd bg-warn-soft p-3 text-base">
          <span className="text-d-dtd">
            <Icon name="key" size={22} />
          </span>
          <span>
            <b>{t("Bạn đang dùng mật khẩu tạm.")}</b> {t("Đặt mật khẩu của riêng bạn để vào các màn khác.")}
          </span>
        </div>
      )}
      {state?.ok && (
        <div role="status" className="flex items-start gap-2 rounded-xl bg-ok-soft p-3 text-base text-ok">
          <Icon name="check" size={22} />
          {state.message}
        </div>
      )}
      <input type="text" name="username" value={username} autoComplete="username" readOnly hidden />
      {(Object.keys(LABEL) as PasswordField[]).map((k) => (
        <label key={k} className="flex flex-col gap-1.5">
          <span className="text-base font-semibold">{LABEL[k]}</span>
          <PasswordInput
            name={k}
            maxLength={200}
            autoComplete={k === "current" ? "current-password" : "new-password"}
            aria-invalid={err?.field === k || undefined}
            aria-describedby={err?.field === k ? `${k}-err` : undefined}
            onChange={() => {
              if (local?.field === k) setLocal(null);
              if (server?.field === k) setCleared(state);
            }}
            className="inp"
          />
          {err?.field === k ? <FieldError id={`${k}-err`}>{err.message}</FieldError> : k === "next" && <span className="meta">{t("Ít nhất {n, number} ký tự, có cả chữ và số, không chứa tên đăng nhập", { n: min })}</span>}
        </label>
      ))}
      <button type="submit" disabled={pending} className="btn btn-pri w-full">
        {pending ? t("Đang lưu…") : t("Đổi mật khẩu")}
      </button>
      <p className="meta">{t("Đổi xong, các máy khác đang đăng nhập bằng tài khoản này sẽ bị đăng xuất. Máy này vẫn giữ đăng nhập.")}</p>
    </form>
  );
}
