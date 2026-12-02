"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { runAction, type ActionState } from "@/server/action-result";
import {
  addDepartment,
  addRoom,
  createStaff,
  markQrPrinted,
  resetStaffPassword,
  rotateRoomQr,
  saveDiet,
  saveMealConfig,
  saveTag,
  setStaffActive,
  unlockStaff,
  updateStaff,
  setCatalogActive,
  setTagPatientSelectable,
  setRoomActive,
  updateDepartment,
  updateRoom,
} from "@/server/admin";
import { requireStaff } from "@/server/session";
import { saveSetting } from "@/server/settings";
import { aiConfigured, setAiEnabled } from "@/server/ai";
import { setFeedbackStatus } from "@/server/app-feedback";
import { labelDay } from "@/server/time";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

const id = z.coerce.number().int().positive();
const role = z.enum(["NURSE", "PVP", "KITCHEN", "ADMIN"]);
const str = (f: FormData, k: string) => String(f.get(k) ?? "");
const tier = z.enum(["THUONG", "VVIP", "TONG_THONG"]);

// ---------------------------------------------------------------- AD01

export async function createStaffAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const { staff, password } = await createStaff(db, { username: str(f, "username"), displayName: str(f, "displayName"), role: role.parse(f.get("role")) }, { channel: "SYSTEM", userId: me.id });
    return {
      message: t("Đã tạo tài khoản {name}", { name: staff.username }),
      secret: { username: staff.username, password },
      href: `/admin/accounts?id=${staff.id}`,
    };
  });
}

export async function updateStaffAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    await updateStaff(db, { by: { channel: "SYSTEM", userId: me.id }, id: id.parse(f.get("id")), displayName: str(f, "displayName"), role: role.parse(f.get("role")), actorId: me.id });
    return t("Đã lưu");
  });
}

export async function staffCommandAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const staffId = id.parse(f.get("id"));
    switch (str(f, "cmd")) {
      case "unlock":
        await unlockStaff(db, { by: { channel: "SYSTEM", userId: me.id }, id: staffId });
        return t("Đã mở khóa, người dùng đăng nhập lại được ngay");
      case "reset": {
        const { password, username } = await resetStaffPassword(db, { by: { channel: "SYSTEM", userId: me.id }, id: staffId });
        return { message: t("Đã đặt lại mật khẩu. Các máy đang đăng nhập bằng tài khoản này đã bị đăng xuất."), secret: { username, password } };
      }
      case "lock":
        await setStaffActive(db, { by: { channel: "SYSTEM", userId: me.id }, id: staffId, active: false, actorId: me.id });
        return t("Đã khóa tài khoản và đăng xuất mọi máy");
      case "activate":
        await setStaffActive(db, { by: { channel: "SYSTEM", userId: me.id }, id: staffId, active: true, actorId: me.id });
        return t("Đã mở lại tài khoản");
      default:
        throw new Error("Thao tác không hợp lệ");
    }
  });
}

// ---------------------------------------------------------------- AD02

export async function addRoomAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const r = await addRoom(db, { code: str(f, "code"), departmentId: id.parse(f.get("departmentId")), tier: tier.parse(f.get("tier") ?? "THUONG") }, { channel: "SYSTEM", userId: me.id });
    return t("Đã thêm phòng {code}. Nhớ in tờ QR dán phòng.", { code: r.code });
  });
}

export async function addDepartmentAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const d = await addDepartment(db, { name: str(f, "name"), floor: Number(f.get("floor")) }, { channel: "SYSTEM", userId: me.id });
    return { message: t("Đã thêm {name}", { name: d.name }), href: `/admin/rooms?departmentId=${d.id}` };
  });
}

export async function rotateQrAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const r = await rotateRoomQr(db, { by: { channel: "SYSTEM", userId: me.id }, roomId: id.parse(f.get("roomId")) });
    return t("Đã đổi mã QR phòng {code}. Tờ cũ không dùng được nữa, hãy in và dán tờ mới.", { code: r.code });
  });
}

/** Ghi nhận đã in tờ QR cho các phòng vừa chọn (sau khi hộp in đóng và người dùng xác nhận đã in xong). */
export async function markPrintedAction(roomIds: number[]): Promise<void> {
  await requireStaff("admin");
  await markQrPrinted(db, { roomIds: z.array(z.number().int().positive()).max(500).parse(roomIds) });
}

// ---------------------------------------------------------------- AD03

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ dạng HH:MM");

export async function saveMealConfigAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const meals = (["SANG", "TRUA", "TOI"] as const).map((meal) => ({
      meal,
      dayOffset: Number(f.get(`${meal}.dayOffset`)),
      time: hhmm.parse(str(f, `${meal}.time`)),
      usualMax: Number(f.get(`${meal}.usualMax`)),
    }));
    const { changes } = await saveMealConfig(db, { by: { channel: "SYSTEM", userId: me.id }, meals });
    const locale = await getLocale();
    const mt = await getMealText();
    const sched = changes.filter((c) => c.from).map((c) => t("{meal} từ {date}", { meal: mt.title(c.meal).toLowerCase(), date: labelDay(c.from!, locale) }));
    return sched.length ? t("Đã lưu. Giờ chốt mới áp dụng {list}.", { list: sched.join(", ") }) : t("Đã lưu cấu hình");
  });
}

export async function saveDietAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const d = await saveDiet(db, { by: { channel: "SYSTEM", userId: me.id }, code: str(f, "code") || undefined, name: str(f, "name") });
    return t("Đã lưu chế độ ăn “{name}”", { name: d.name });
  });
}

export async function saveTagAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const g = await saveTag(db, { by: { channel: "SYSTEM", userId: me.id }, code: str(f, "code") || undefined, label: str(f, "label") });
    return t("Đã lưu “{name}”", { name: g.label });
  });
}

export async function saveContactAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    await saveSetting(db, "passwordContact", str(f, "passwordContact"), { channel: "SYSTEM", userId: me.id });
    return t("Đã lưu người liên hệ khi quên mật khẩu");
  });
}

/** Công tắc "Dùng AI gợi ý". Bật được cả khi chưa có khóa, nhưng AI chỉ chạy khi có khóa. */
export async function setAiAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const on = f.get("on") === "1";
    await setAiEnabled(db, on);
    if (!on) return t("Đã tắt AI gợi ý");
    return aiConfigured() ? t("Đã bật AI gợi ý") : t("Đã bật, nhưng AI chỉ chạy khi máy chủ có OPENAI_API_KEY");
  });
}

export async function updateRoomAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const r = await updateRoom(db, { by: { channel: "SYSTEM", userId: me.id }, id: id.parse(f.get("id")), code: str(f, "code"), tier: tier.parse(f.get("tier")) });
    return { message: t("Đã lưu phòng {code}", { code: r.code }), href: `/admin/rooms?departmentId=${r.departmentId}` };
  });
}

export async function updateDepartmentAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const d = await updateDepartment(db, { by: { channel: "SYSTEM", userId: me.id }, id: id.parse(f.get("id")), name: str(f, "name"), floor: Number(f.get("floor")) });
    return { message: t("Đã lưu {name}", { name: d.name }), href: `/admin/rooms?departmentId=${d.id}` };
  });
}

export async function setRoomActiveAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const active = str(f, "active") === "1";
    const r = await setRoomActive(db, { by: { channel: "SYSTEM", userId: me.id }, id: id.parse(f.get("id")), active });
    return active ? t("Đã dùng lại phòng {code}", { code: r.code }) : t("Đã ngừng dùng phòng {code}. Phòng không còn trong danh sách nhận bệnh nhân.", { code: r.code });
  });
}

export async function setCatalogActiveAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const active = str(f, "active") === "1";
    const kind = z.enum(["diet", "tag"]).parse(f.get("kind"));
    await setCatalogActive(db, { by: { channel: "SYSTEM", userId: me.id }, kind, code: str(f, "code"), active });
    return active ? t("Đã dùng lại") : t("Đã ngừng dùng. Mục này không còn trong lựa chọn mới.");
  });
}

export async function setTagFamilyAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const value = str(f, "value") === "1";
    await setTagPatientSelectable(db, { by: { channel: "SYSTEM", userId: me.id }, code: str(f, "code"), value });
    return value ? t("Người nhà đã chọn được mục này") : t("Người nhà không còn tự chọn mục này");
  });
}

// ---------------------------------------------------------------- Phản hồi app

export async function feedbackStatusAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  const t = await getExtracted();
  return runAction(async () => {
    const status = z.enum(["NEW", "SEEN", "DONE"]).parse(f.get("status"));
    await setFeedbackStatus(db, { id: id.parse(f.get("id")), status });
    return status === "DONE" ? t("Đã đánh dấu đã xử lý") : status === "SEEN" ? t("Đã đánh dấu đã xem") : t("Đã chuyển về chưa xem");
  });
}
