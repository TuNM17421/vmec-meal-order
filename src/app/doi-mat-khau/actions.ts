"use server";

import { db } from "@/server/db";
import { changeOwnPassword } from "@/server/auth";
import { OrderError } from "@/server/errors";
import { runAction, type ActionState } from "@/server/action-result";
import { readSessionToken, requireStaff } from "@/server/session";

export async function changePasswordAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff();
  const keepToken = await readSessionToken();
  return runAction(async () => {
    const next = String(f.get("next") ?? "");
    if (next !== String(f.get("confirm") ?? "")) throw new OrderError("PASSWORD_INVALID", "Hai ô mật khẩu mới chưa giống nhau");
    await changeOwnPassword(db, { staffId: me.id, current: String(f.get("current") ?? ""), next, keepToken });
    return "Đã đổi mật khẩu. Các máy khác đang đăng nhập tài khoản này đã bị đăng xuất.";
  });
}
