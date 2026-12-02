"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/server/db";
import { authenticate, createSession, deleteSession } from "@/server/auth";
import { OrderError } from "@/server/errors";
import { clientIp, loginByIp, loginOverall } from "@/server/rate-limit";
import { vnTime } from "@/server/time";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "@/server/session";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Chưa nhập tên đăng nhập").max(50),
  password: z.string().min(1, "Chưa nhập mật khẩu").max(200),
});

export type LoginState = {
  ok: false;
  message: string;
  /** Ô cần tô đỏ. */
  field?: "username" | "password";
  /** Giờ mở khóa (giờ Việt Nam, "HH:MM") khi tài khoản đang tạm khóa. */
  lockedUntil?: string;
  /** Số lần thử còn lại trước khi bị khóa (từ lần sai thứ 3). */
  remaining?: number;
  username?: string;
} | null;

export async function login(_: LoginState, formData: FormData): Promise<LoginState> {
  const t = await getExtracted();
  const locale = await getLocale();
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  const username = String(formData.get("username") ?? "").slice(0, 50);
  if (!parsed.success) {
    const field = parsed.error.issues[0].path[0] === "password" ? "password" : "username";
    return { ok: false, message: tr(locale, parsed.error.issues[0].message), field, username };
  }
  // Trước khi chạm DB và băm mật khẩu, để gửi dồn dập không làm chậm app và không làm phình nhật ký.
  if (!loginByIp(clientIp((await headers()).get("x-forwarded-for"))) || !loginOverall("all")) {
    return { ok: false, message: tr(locale, "Hệ thống đang bận, thử lại sau một phút"), username };
  }
  let mustChange = false;
  const userAgent = (await headers()).get("user-agent");
  try {
    const staff = await authenticate(db, parsed.data);
    const { token, expiresAt } = await createSession(db, { staffId: staff.id, userAgent });
    await setSessionCookie(token, expiresAt);
    mustChange = !!staff.mustChangePassword;
  } catch (e) {
    if (e instanceof OrderError && e.code === "LOGIN_LOCKED") {
      const until = (e.details as { lockedUntil?: string } | undefined)?.lockedUntil;
      const at = until ? vnTime(new Date(until)) : undefined;
      const who = username.trim().toLowerCase();
      return { ok: false, message: at ? t("Tài khoản {who} tạm khóa tới {at}", { who, at }) : t("Tài khoản {who} đang tạm khóa", { who }), lockedUntil: at, username };
    }
    if (e instanceof OrderError && e.code === "TOO_MANY_REQUESTS") return { ok: false, message: tr(locale, e.message), username };
    if (e instanceof OrderError) {
      const remaining = (e.details as { remaining?: number } | undefined)?.remaining;
      return { ok: false, message: tr(locale, e.message), field: "password", username, remaining };
    }
    throw e;
  }
  // Vừa nhận mật khẩu tạm thì vào thẳng màn Đổi mật khẩu.
  redirect(mustChange ? "/account/password" : "/");
}

export async function logout() {
  const token = await readSessionToken();
  if (token) await deleteSession(db, { token });
  await clearSessionCookie();
  redirect("/login");
}
