// Cấu hình chung do quản trị sửa ở màn Cấu hình. Khóa cố định trong mã, giá trị là chữ.

import type { PrismaClient } from "@prisma/client";
import { auditOp, whoIs, type Actor } from "./audit";

type Db = PrismaClient;

export const SETTING_DEFAULTS = {
  /** Hiện dưới "Quên mật khẩu?" ở màn Đăng nhập. */
  passwordContact: "Quản trị hệ thống",
  /** Công tắc "Dùng AI gợi ý": "1" bật, "0" tắt. Tắt mặc định; còn cần OPENAI_API_KEY. */
  aiSuggest: "0",
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;

export async function getSetting(db: Db, key: SettingKey): Promise<string> {
  const row = await db.appSetting.findUnique({ where: { key } });
  return row?.value.trim() || SETTING_DEFAULTS[key];
}

export async function saveSetting(db: Db, key: SettingKey, value: string, by?: Actor): Promise<void> {
  const v = value.trim().slice(0, 200);
  const old = (await db.appSetting.findUnique({ where: { key } }))?.value ?? null;
  if ((old ?? "") === v) return;
  const who = await whoIs(db, by);
  const log = auditOp(db, who, { category: "CONFIG", action: "SETTING_UPDATE", subject: key, summary: `Đổi cấu hình "${key}"`, before: { value: old }, after: { value: v || null } });
  if (!v) {
    await db.$transaction([db.appSetting.deleteMany({ where: { key } }), log]);
    return;
  }
  await db.$transaction([db.appSetting.upsert({ where: { key }, create: { key, value: v }, update: { value: v } }), log]);
}
