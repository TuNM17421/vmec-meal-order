"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { Icon } from "@/app/[lang]/_components/icons";
import { FieldError, PasswordInput } from "@/app/[lang]/_components/password-input";
import { login, type LoginState } from "./actions";
import { useExtracted } from "next-intl";

type Field = "username" | "password";

/**
 * NV01 / NV01b: thẻ đăng nhập.
 *  - Tự báo lỗi tiếng Việt dưới ô (không dùng bóng thoại của trình duyệt).
 *  - Sai mật khẩu: tô đỏ ô, từ lần thứ 3 ghi số lần còn lại.
 *  - Bị khóa: ghi tên tài khoản và giờ mở; sửa ô Tên đăng nhập thì bỏ thông báo và bật lại nút.
 */
export function LoginForm({ contact }: { contact: string }) {
  const t = useExtracted();
  const [state, formAction, pending] = useActionState<LoginState, FormData>(login, null);
  // Lỗi kiểm tra ngay trên máy (ô trống) và kết quả máy chủ mà người dùng đã sửa lại.
  const [local, setLocal] = useState<{ field: Field; message: string } | null>(null);
  const [editedFrom, setEditedFrom] = useState<LoginState>(null);
  const userRef = useRef<HTMLInputElement>(null);
  const fresh = state && editedFrom !== state ? state : null;
  const locked = !!fresh?.lockedUntil;
  const err = local ?? (fresh?.field ? { field: fresh.field, message: fresh.message } : null);
  const bad = (f: Field) => err?.field === f;

  // Máy tính (chuột) thì đặt sẵn con trỏ vào ô tên; máy cảm ứng không tự bật bàn phím.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) userRef.current?.focus();
  }, []);

  return (
    <form
      action={formAction}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || locked) return;
        const data = new FormData(e.currentTarget);
        if (!String(data.get("username") ?? "").trim()) return setLocal({ field: "username", message: t("Chưa nhập tên đăng nhập") });
        if (!String(data.get("password") ?? "")) return setLocal({ field: "password", message: t("Chưa nhập mật khẩu") });
        setLocal(null);
        startTransition(() => formAction(data));
      }}
      className="card flex w-[440px] max-w-full flex-col gap-5 p-8"
    >
      <div className="flex items-center gap-3">
        <span className="text-primary">
          <Icon name="logo" size={36} />
        </span>
        <h1 className="text-[26px] font-semibold">{t("Suất ăn nội trú")}</h1>
      </div>

      {locked && (
        <div className="alert-danger items-center" role="alert">
          <Icon name="lock" size={28} />
          <div className="flex flex-col">
            <b className="text-[17px]">{fresh.message}</b>
            <span className="text-[15px]">{t("Nhập sai nhiều lần. Đăng nhập tài khoản khác thì sửa ô Tên đăng nhập.")}</span>
          </div>
        </div>
      )}

      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        {t("Tên đăng nhập")}
        <input
          ref={userRef}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={state?.username}
          onChange={() => {
            if (state && editedFrom !== state) setEditedFrom(state);
            if (local?.field === "username") setLocal(null);
          }}
          aria-invalid={bad("username") || undefined}
          aria-describedby={bad("username") ? "user-err" : undefined}
          className="inp font-normal"
        />
        {bad("username") && <FieldError id="user-err">{err?.message}</FieldError>}
      </label>
      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        {t("Mật khẩu")}
        <PasswordInput
          name="password"
          autoComplete="current-password"
          onChange={() => local?.field === "password" && setLocal(null)}
          aria-invalid={bad("password") || undefined}
          aria-describedby={bad("password") ? "pw-err" : undefined}
          className="inp font-normal"
        />
        {bad("password") && (
          <FieldError id="pw-err">
            {err?.message}
            {!local && ` · ${fresh?.remaining !== undefined ? t("còn {n, number} lần thử", { n: fresh.remaining }) : t("sai 5 lần sẽ khóa 15 phút")}`}
          </FieldError>
        )}
      </label>

      <button type="submit" disabled={pending || locked} className="btn btn-pri min-h-[60px] w-full text-[17px]">
        {pending ? t("Đang đăng nhập…") : t("Đăng nhập")}
      </button>
      <details className="more self-center">
        <summary>{t("Quên mật khẩu?")}</summary>
        <div className="body">{t("Liên hệ {contact} để đặt lại mật khẩu.", { contact })}</div>
      </details>
    </form>
  );
}
