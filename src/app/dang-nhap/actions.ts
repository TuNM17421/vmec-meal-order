"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/server/db";
import { authenticate, createSession, deleteSession } from "@/server/auth";
import { OrderError } from "@/server/errors";
import type { ActionState } from "@/server/action-result";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "@/server/session";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Chưa nhập tên đăng nhập").max(50),
  password: z.string().min(1, "Chưa nhập mật khẩu").max(200),
});

export async function login(_: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  try {
    const staff = await authenticate(db, parsed.data);
    const { token, expiresAt } = await createSession(db, { staffId: staff.id });
    await setSessionCookie(token, expiresAt);
  } catch (e) {
    if (e instanceof OrderError) return { ok: false, message: e.message };
    throw e;
  }
  redirect("/");
}

export async function logout() {
  const token = await readSessionToken();
  if (token) await deleteSession(db, { token });
  await clearSessionCookie();
  redirect("/dang-nhap");
}
