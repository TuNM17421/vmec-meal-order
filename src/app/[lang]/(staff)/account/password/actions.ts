"use server";

import { refresh } from "next/cache";
import { db } from "@/server/db";
import { changeOwnPassword } from "@/server/auth";
import { OrderError } from "@/server/errors";
import { readSessionToken, requireStaff } from "@/server/session";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

export type PasswordField = "current" | "next" | "confirm";
export type PasswordState = { ok: boolean; message: string; field?: PasswordField; href?: string } | null;

export async function changePasswordAction(_: PasswordState, f: FormData): Promise<PasswordState> {
  const t = await getExtracted();
  const locale = await getLocale();
  const me = await requireStaff();
  const keepToken = await readSessionToken();
  const next = String(f.get("next") ?? "");
  if (next !== String(f.get("confirm") ?? "")) return { ok: false, field: "confirm", message: t("Hai ô mật khẩu mới chưa giống nhau") };
  try {
    await changeOwnPassword(db, { staffId: me.id, current: String(f.get("current") ?? ""), next, keepToken });
  } catch (e) {
    if (e instanceof OrderError) return { ok: false, field: e.code === "PASSWORD_INVALID" ? "next" : "current", message: tr(locale, e.message) };
    throw e;
  }
  refresh();
  // Đổi xong mật khẩu tạm thì vào Trang chủ luôn.
  return { ok: true, message: t("Đã đổi mật khẩu. Các máy khác đang đăng nhập tài khoản này đã bị đăng xuất."), href: me.mustChangePassword ? "/" : undefined };
}
