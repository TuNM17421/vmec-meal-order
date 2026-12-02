"use server";

import { db } from "@/server/db";
import { requireStaff } from "@/server/session";
import { runAction, type ActionState } from "@/server/action-result";
import { reportBug, snoozeSurvey, submitSurvey, type Who } from "@/server/app-feedback";
import { getExtracted } from "next-intl/server";

// Báo lỗi và khảo sát của nhân viên (mọi vai trò). Người nhà dùng action riêng ở /rooms/[code]/actions.ts.

async function me(): Promise<Who> {
  const s = await requireStaff("any");
  return { kind: "staff", staffUserId: s.id, role: s.role };
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function reportBugAction(_: ActionState, f: FormData): Promise<ActionState> {
  const who = await me();
  const t = await getExtracted();
  return runAction(async () => {
    await reportBug(db, who, { choice: str(f, "choice"), comment: str(f, "comment"), page: str(f, "page"), device: str(f, "device") });
    return t("Đã gửi báo lỗi cho quản trị. Cảm ơn bạn");
  });
}

export async function surveyAction(_: ActionState, f: FormData): Promise<ActionState> {
  const who = await me();
  const t = await getExtracted();
  return runAction(async () => {
    await submitSurvey(db, who, { stars: Number(f.get("stars") ?? 0), choice: str(f, "choice"), comment: str(f, "comment"), page: str(f, "page"), device: str(f, "device") });
    return t("Cảm ơn bạn đã góp ý");
  });
}

export async function snoozeSurveyAction(): Promise<ActionState> {
  const who = await me();
  const t = await getExtracted();
  return runAction(async () => {
    await snoozeSurvey(db, who);
    return t("Sẽ hỏi lại sau vài ngày");
  });
}
