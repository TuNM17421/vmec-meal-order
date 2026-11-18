"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { runAction, type ActionState } from "@/server/action-result";
import { requireStaff } from "@/server/session";
import {
  addMenuItem,
  copyWeek,
  createDish,
  importMenu,
  parseMenuWorkbook,
  planMenuImport,
  removeMenuItem,
  type ImportPlan,
  updateDish,
} from "@/server/menu";
import { OrderError } from "@/server/errors";
import { addDays, labelDay } from "@/server/time";
import { attachPhotosByName, deleteDishPhoto, isImageFile, saveDishPhoto } from "@/server/photos";
import { TRAIT_CODES, TRAIT_LABEL } from "@/server/traits";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ");
const track = z.enum(["CHUNG", "O_CU"]).catch("CHUNG");
const slotSchema = z.object({
  serviceDate: isoDate,
  meal: z.enum(["SANG", "TRUA", "TOI"]),
  track,
  dishId: z.coerce.number().int().positive("Chưa chọn món"),
});

export async function addMenuItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  return runAction(async () => {
    await addMenuItem(db, { ...slotSchema.parse(Object.fromEntries(formData)), by: { channel: "KITCHEN", userId: staff.id } });
    return "Đã thêm món";
  });
}

export async function removeMenuItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  return runAction(async () => {
    const input = slotSchema.parse(Object.fromEntries(formData));
    const { flagged } = await removeMenuItem(db, { ...input, actorId: staff.id });
    const dish = await db.dish.findUnique({ where: { id: input.dishId }, select: { name: true } });
    const name = dish?.name ?? "món";
    return {
      message: flagged.length ? `Đã bỏ ${name}. ${flagged.length} phiếu đã chọn món này được đánh dấu để chọn lại.` : `Đã bỏ ${name}`,
      // Hoàn tác thêm lại món vào bữa (phiếu đã đánh dấu chọn lại vẫn giữ đánh dấu).
      undo: { serviceDate: input.serviceDate, meal: input.meal, track: input.track, dishId: String(input.dishId) },
    };
  });
}

export async function copyPreviousWeekAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  return runAction(async () => {
    const monday = isoDate.parse(formData.get("monday"));
    const { added, skippedLocked } = await copyWeek(db, { by: { channel: "KITCHEN", userId: staff.id }, fromMonday: addDays(monday, -7), toMonday: monday, track: track.parse(formData.get("track")) });
    const locked = skippedLocked ? `, bỏ qua ${skippedLocked} món ở các bữa đã qua giờ chốt` : "";
    return added || skippedLocked
      ? `Đã chép ${added} món từ tuần ${labelDay(addDays(monday, -7))}${locked}`
      : "Tuần trước chưa có thực đơn, hoặc tuần này đã có đủ các món đó";
  });
}

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_PHOTOS = 60;

export type ImportState = {
  ok: boolean;
  message: string;
  rows?: { row: number; message: string }[];
  /** Bước 2: kết quả kiểm tra, chưa ghi gì vào thực đơn. */
  plan?: ImportPlan;
  fileName?: string;
  /** Số món trong file (đếm cả món lỗi). */
  dishCount?: number;
  /** Ảnh gửi kèm: đã gắn vào món nào, file nào không khớp tên món. */
  photos?: { saved: string[]; unmatched: string[] };
  /** Dòng trong file không nhập (ví dụ bữa phụ hệ thống chưa có). */
  skipped?: string[];
  /** Bước 3: đã đăng. */
  published?: { added: number; removed: number; flagged: number; newDishes: number };
} | null;

function isXlsx(f: File) {
  return /\.xlsx$/i.test(f.name) || f.type.includes("spreadsheetml");
}

/**
 * Đăng thực đơn từ Excel theo 3 bước: tải file (kèm ảnh món), kiểm tra (xem trước), đăng.
 * Ảnh món gắn ngay ở bước kiểm tra (không ảnh hưởng thực đơn). Bước đăng đọc lại file và kiểm tra lại
 * từ đầu, không tin kết quả xem trước gửi từ trình duyệt.
 */
export async function importMenuAction(_: ImportState, formData: FormData): Promise<ImportState> {
  const staff = await requireStaff("kitchen");
  const intent = formData.get("intent") === "publish" ? "publish" : "check";
  const files = [...formData.getAll("upload"), ...formData.getAll("photos")].filter((f): f is File => f instanceof File && f.size > 0);
  const file = files.find(isXlsx);
  if (!file) return { ok: false, message: "Chưa có file Excel (.xlsx) thực đơn" };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: "File Excel quá lớn (tối đa 2 MB)" };

  let photos: { saved: string[]; unmatched: string[] } | undefined;
  if (intent === "check") {
    const images = files.filter((f) => f !== file && isImageFile(f));
    if (images.length > MAX_PHOTOS) return { ok: false, message: `Gửi tối đa ${MAX_PHOTOS} ảnh mỗi lần` };
    if (images.length) {
      try {
        photos = await attachPhotosByName(db, images);
      } catch (e) {
        if (e instanceof OrderError) return { ok: false, message: e.message };
        throw e;
      }
    }
  }

  const { rows, errors, skipped } = await parseMenuWorkbook(await file.arrayBuffer());
  if (errors.length) return { ok: false, message: "File có lỗi, sửa rồi tải lại", rows: errors, fileName: file.name, photos, skipped };
  const plan = await planMenuImport(db, { rows });
  const base = { plan, fileName: file.name, dishCount: rows.length, photos, skipped };
  if (plan.errors.length) {
    return { ok: false, message: "File có lỗi, sửa rồi kiểm tra lại", rows: plan.errors, ...base };
  }
  if (intent === "check") {
    return { ok: true, message: "Kiểm tra xong, chưa đăng", ...base };
  }
  try {
    const r = await importMenu(db, { rows, actorId: staff.id });
    refresh();
    return {
      ok: true,
      ...base,
      published: { added: r.added, removed: r.removed, flagged: r.flagged, newDishes: r.newDishes },
      message: `Đã đăng ${r.slots} bữa: thêm ${r.added} món, bỏ ${r.removed} món${r.newDishes ? `, ${r.newDishes} món mới vào danh mục` : ""}`,
    };
  } catch (e) {
    if (e instanceof OrderError) {
      const rows = (e.details as { errors?: { row: number; message: string }[] } | undefined)?.errors;
      return { ok: false, message: e.message, rows, ...base };
    }
    throw e;
  }
}

const dishSchema = z.object({
  name: z.string(),
  category: z.string(),
  standingMeals: z.array(z.enum(["SANG", "TRUA", "TOI"])),
});

function dishInput(formData: FormData) {
  const raw = Object.fromEntries(formData);
  return {
    ...dishSchema.parse({ ...raw, standingMeals: formData.getAll("standingMeals").map(String),
      // Ô thẻ có mặt trong form (kể cả khi không bật thẻ nào) thì coi là bếp đã gắn thẻ cho món.
      traits: formData.has("traitsField") ? formData.getAll("traits").map(String) : undefined,
    }),
    diets: formData.getAll("diets").map(String),
  };
}

async function savePhotoFrom(formData: FormData, dishId: number) {
  const photo = formData.get("photo");
  if (photo instanceof File && photo.size > 0) {
    if (!isImageFile(photo)) throw new OrderError("IMPORT_INVALID", "Ảnh món phải là file ảnh (jpg, png, webp)");
    await saveDishPhoto(db, { dishId, data: await photo.arrayBuffer() });
  }
}

export async function createDishAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  return runAction(async () => {
    const dish = await createDish(db, dishInput(formData), { channel: "KITCHEN", userId: staff.id });
    await savePhotoFrom(formData, dish.id);
    const back = String(formData.get("back") ?? "");
    return { message: `Đã thêm món "${dish.name}"`, href: back.startsWith("/bep/") ? back : undefined };
  });
}

export async function updateDishAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  return runAction(async () => {
    const id = z.coerce.number().int().positive().parse(formData.get("id"));
    const dish = await updateDish(db, id, dishInput(formData), { channel: "KITCHEN", userId: staff.id });
    await savePhotoFrom(formData, dish.id);
    if (formData.get("removePhoto") === "1") await deleteDishPhoto(db, dish.id);
    const back = String(formData.get("back") ?? "");
    return { message: `Đã lưu "${dish.name}"`, href: back.startsWith("/bep/") ? back : undefined };
  });
}

/**
 * Gắn thẻ thành phần ngay trên bảng danh mục, một hoặc nhiều món một lần.
 * mode=set: đặt đúng các thẻ gửi lên (rỗng = "Không có"); mode=add: thêm một thẻ; mode=remove: bỏ một thẻ.
 */
export async function setDishTraitsAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    const ids = z.array(z.coerce.number().int().positive()).min(1, "Chưa chọn món").max(200).parse(formData.getAll("id"));
    const mode = z.enum(["set", "add", "remove"]).parse(formData.get("mode"));
    const traits = z.array(z.enum(TRAIT_CODES)).parse(formData.getAll("traits"));
    const dishes = await db.dish.findMany({ where: { id: { in: ids }, mamTrack: null }, select: { id: true, traits: true } });
    await db.$transaction(
      dishes.map((d) => {
        const next = new Set(mode === "set" ? traits : d.traits);
        if (mode === "add") traits.forEach((t) => next.add(t));
        if (mode === "remove") traits.forEach((t) => next.delete(t));
        // Chay được không đi cùng thịt, hải sản.
        if (mode === "add" && traits.some((t) => ["HAI_SAN", "BO", "LON", "GA"].includes(t))) next.delete("CHAY");
        return db.dish.update({ where: { id: d.id }, data: { traits: TRAIT_CODES.filter((c) => next.has(c)), traitsSet: true } });
      }),
    );
    const what = mode === "set" && !traits.length ? "Không có thành phần cần báo" : traits.map((t) => TRAIT_LABEL[t]).join(", ");
    return dishes.length > 1 ? `Đã gắn "${what}" cho ${dishes.length} món` : mode === "remove" ? `Đã bỏ thẻ ${what}` : `Đã lưu thẻ: ${what || "Không có"}`;
  });
}
