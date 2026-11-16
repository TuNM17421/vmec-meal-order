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
} from "@/server/admin";
import { requireStaff } from "@/server/session";
import { saveSetting } from "@/server/settings";
import { labelDay } from "@/server/time";
import { MEAL_LABEL } from "@/server/menu";

const id = z.coerce.number().int().positive();
const role = z.enum(["NURSE", "PVP", "KITCHEN", "ADMIN"]);
const str = (f: FormData, k: string) => String(f.get(k) ?? "");

// ---------------------------------------------------------------- AD01

export async function createStaffAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  return runAction(async () => {
    const { staff, password } = await createStaff(db, { username: str(f, "username"), displayName: str(f, "displayName"), role: role.parse(f.get("role")) });
    return `Đã tạo ${staff.username}. Mật khẩu tạm: ${password} (chỉ hiện một lần, đưa trực tiếp cho người dùng)`;
  });
}

export async function updateStaffAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  return runAction(async () => {
    await updateStaff(db, { id: id.parse(f.get("id")), displayName: str(f, "displayName"), role: role.parse(f.get("role")), actorId: me.id });
    return "Đã lưu";
  });
}

export async function staffCommandAction(_: ActionState, f: FormData): Promise<ActionState> {
  const me = await requireStaff("admin");
  return runAction(async () => {
    const staffId = id.parse(f.get("id"));
    switch (str(f, "cmd")) {
      case "unlock":
        await unlockStaff(db, { id: staffId });
        return "Đã mở khóa, người dùng đăng nhập lại được ngay";
      case "reset": {
        const { password } = await resetStaffPassword(db, { id: staffId });
        return `Mật khẩu tạm mới: ${password} (chỉ hiện một lần). Các máy đang đăng nhập bằng tài khoản này đã bị đăng xuất.`;
      }
      case "lock":
        await setStaffActive(db, { id: staffId, active: false, actorId: me.id });
        return "Đã khóa tài khoản và đăng xuất mọi máy";
      case "activate":
        await setStaffActive(db, { id: staffId, active: true, actorId: me.id });
        return "Đã mở lại tài khoản";
      default:
        throw new Error("Thao tác không hợp lệ");
    }
  });
}

// ---------------------------------------------------------------- AD02

export async function addRoomAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  return runAction(async () => {
    const r = await addRoom(db, { code: str(f, "code"), departmentId: id.parse(f.get("departmentId")) });
    return `Đã thêm phòng ${r.code}. Nhớ in tờ QR dán phòng.`;
  });
}

export async function addDepartmentAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  return runAction(async () => {
    const d = await addDepartment(db, { name: str(f, "name"), floor: Number(f.get("floor")) });
    return { message: `Đã thêm ${d.name}`, href: `/quan-tri/phong?khoa=${d.id}` };
  });
}

export async function rotateQrAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  return runAction(async () => {
    const r = await rotateRoomQr(db, { roomId: id.parse(f.get("roomId")) });
    return `Đã đổi mã QR phòng ${r.code}. Tờ cũ không dùng được nữa, hãy in và dán tờ mới.`;
  });
}

/** Ghi nhận đã in tờ QR cho các phòng vừa chọn (gọi ngay trước khi mở hộp in). */
export async function markPrintedAction(roomIds: number[]): Promise<void> {
  await requireStaff("admin");
  await markQrPrinted(db, { roomIds: z.array(z.number().int().positive()).max(500).parse(roomIds) });
}

// ---------------------------------------------------------------- AD03

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ dạng HH:MM");

export async function saveMealConfigAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  return runAction(async () => {
    const meals = (["SANG", "TRUA", "TOI"] as const).map((meal) => ({
      meal,
      dayOffset: Number(f.get(`${meal}.dayOffset`)),
      time: hhmm.parse(str(f, `${meal}.time`)),
      usualMax: Number(f.get(`${meal}.usualMax`)),
    }));
    const { changes } = await saveMealConfig(db, { meals });
    const sched = changes.filter((c) => c.from).map((c) => `bữa ${MEAL_LABEL[c.meal].toLowerCase()} từ ${labelDay(c.from!)}`);
    return sched.length ? `Đã lưu. Giờ chốt mới áp dụng ${sched.join(", ")}.` : "Đã lưu cấu hình";
  });
}

export async function saveDietAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  return runAction(async () => {
    const d = await saveDiet(db, { code: str(f, "code") || undefined, name: str(f, "name") });
    return `Đã lưu chế độ ăn "${d.name}"`;
  });
}

export async function saveTagAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  return runAction(async () => {
    const t = await saveTag(db, { code: str(f, "code") || undefined, label: str(f, "label") });
    return `Đã lưu "${t.label}"`;
  });
}

export async function saveContactAction(_: ActionState, f: FormData): Promise<ActionState> {
  await requireStaff("admin");
  return runAction(async () => {
    await saveSetting(db, "passwordContact", str(f, "passwordContact"));
    return "Đã lưu người liên hệ khi quên mật khẩu";
  });
}
