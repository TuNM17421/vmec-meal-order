"use client";

import { startTransition, useActionState } from "react";
import { Icon } from "@/app/_components/icons";
import { login, type LoginState } from "./actions";

/** NV01 / NV01b: thẻ đăng nhập; sai mật khẩu tô đỏ ô, bị khóa thì hiện giờ mở và tắt nút. */
export function LoginForm() {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(login, null);
  const locked = !!state?.lockedUntil;
  const bad = (f: "username" | "password") => state?.field === f;
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
      className="card flex w-[440px] max-w-full flex-col gap-5 p-8"
    >
      <div className="flex items-center gap-3">
        <span className="text-primary">
          <Icon name="logo" size={36} />
        </span>
        <h1 className="text-[26px] font-semibold">Suất ăn nội trú</h1>
      </div>

      {locked && (
        <div className="alert-danger items-center" role="alert">
          <Icon name="lock" size={28} />
          <div className="flex flex-col">
            <b className="text-[17px]">{state.message}</b>
            <span className="num text-[15px]">Thử lại lúc {state.lockedUntil}</span>
          </div>
        </div>
      )}

      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        Tên đăng nhập
        <input
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={state?.username}
          aria-invalid={bad("username") || undefined}
          className="inp font-normal"
        />
        {bad("username") && <span className="text-sm font-medium text-danger">{state?.message}</span>}
      </label>
      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        Mật khẩu
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={bad("password") || undefined}
          aria-describedby="pw-hint"
          className="inp font-normal"
        />
        {bad("password") && (
          <span id="pw-hint" role="alert" className="flex items-center gap-1.5 text-sm font-medium text-danger">
            <Icon name="warn" size={18} />
            {state?.message} · sai 5 lần sẽ khóa 15 phút
          </span>
        )}
      </label>

      <button type="submit" disabled={pending || locked} className="btn btn-pri min-h-[60px] w-full text-[17px]">
        {pending ? "Đang đăng nhập…" : "Đăng nhập"}
      </button>
      <details className="more self-center">
        <summary>Quên mật khẩu?</summary>
        <div className="body">Liên hệ quản trị hệ thống để đặt lại.</div>
      </details>
    </form>
  );
}
