"use client";

import { useState, type InputHTMLAttributes } from "react";
import { Icon } from "./icons";
import { useExtracted } from "next-intl";

/** Ô mật khẩu có nút hiện, ẩn ở cuối ô (gõ trên máy cảm ứng dễ sai). */
export function PasswordInput({ className = "", ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const t = useExtracted();
  const [show, setShow] = useState(false);
  return (
    <span className="relative flex">
      <input {...props} type={show ? "text" : "password"} className={`${className} w-full pr-14`} />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? t("Ẩn mật khẩu") : t("Hiện mật khẩu")}
        aria-pressed={show}
        className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-muted hover:text-ink"
      >
        <Icon name={show ? "eyeOff" : "eye"} size={22} />
      </button>
    </span>
  );
}

/** Dòng lỗi dưới ô: chữ đỏ có biểu tượng, đọc được bằng trình đọc màn hình. */
export function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <span id={id} role="alert" className="flex items-center gap-1.5 text-sm font-medium text-danger">
      <Icon name="warn" size={18} />
      {children}
    </span>
  );
}
