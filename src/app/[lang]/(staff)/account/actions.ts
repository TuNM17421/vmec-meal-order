"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { runAction, type ActionState } from "@/server/action-result";
import { signOutSessions, updateOwnPhoneExt } from "@/server/profile";
import { readSessionToken, requireStaff } from "@/server/session";
import { getExtracted } from "next-intl/server";

/** Hồ sơ của tôi: tự sửa số máy lẻ. */
export async function savePhoneExtAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const t = await getExtracted();
  return runAction(async () => {
    await updateOwnPhoneExt(db, { staffId: me.id, phoneExt: String(f.get("phoneExt") ?? "") });
    return t("Đã lưu số máy lẻ");
  });
}

/** Đăng xuất một máy khác (có sessionId) hoặc mọi máy khác. Không bao giờ đăng xuất máy đang dùng. */
export async function signOutSessionsAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const t = await getExtracted();
  const token = await readSessionToken();
  return runAction(async () => {
    if (!token) return t("Không có máy nào khác đang đăng nhập");
    const raw = f.get("sessionId");
    const sessionId = raw ? z.coerce.number().int().positive().parse(raw) : undefined;
    const n = await signOutSessions(db, { staffId: me.id, currentToken: token, sessionId });
    if (!n) return t("Không có máy nào khác đang đăng nhập");
    return sessionId ? t("Đã đăng xuất máy đó") : t("Đã đăng xuất {n, plural, other {# máy}} khác", { n });
  });
}
