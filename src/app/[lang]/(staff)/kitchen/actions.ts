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
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ"); // runAction dịch lỗi zod qua tr()
const track = z.enum(["CHUNG", "O_CU"]).catch("CHUNG");
const slotSchema = z.object({
  serviceDate: isoDate,
  meal: z.enum(["SANG", "TRUA", "TOI"]),
  track,
  dishId: z.coerce.number().int().positive("Chưa chọn món"),
});

export async function addMenuItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  return runAction(async () => {
    await addMenuItem(db, { ...slotSchema.parse(Object.fromEntries(formData)), by: { channel: "KITCHEN", userId: staff.id } });
    return t("Đã thêm món");
  });
}

export async function removeMenuItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  return runAction(async () => {
    const input = slotSchema.parse(Object.fromEntries(formData));
    const { flagged } = await removeMenuItem(db, { ...input, actorId: staff.id });
    const dish = await db.dish.findUnique({ where: { id: input.dishId }, select: { name: true } });
    const name = dish?.name ?? t("món");
    return {
      message: flagged.length ? t("Đã bỏ {dish}. {n, plural, other {# phiếu}} đã chọn món này được đánh dấu để chọn lại.", { dish: name, n: flagged.length }) : t("Đã bỏ {dish}", { dish: name }),
      // Hoàn tác thêm lại món vào bữa (phiếu đã đánh dấu chọn lại vẫn giữ đánh dấu).
      undo: { serviceDate: input.serviceDate, meal: input.meal, track: input.track, dishId: String(input.dishId) },
    };
  });
}

export async function copyPreviousWeekAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  return runAction(async () => {
    const monday = isoDate.parse(formData.get("monday"));
    const { added, skippedLocked } = await copyWeek(db, { by: { channel: "KITCHEN", userId: staff.id }, fromMonday: addDays(monday, -7), toMonday: monday, track: track.parse(formData.get("track")) });
    const locale = await getLocale();
    const locked = skippedLocked ? `, ${t("bỏ qua {n, plural, other {# món}} ở các bữa đã qua giờ chốt", { n: skippedLocked })}` : "";
    return added || skippedLocked
      ? t("Đã chép {n, plural, other {# món}} từ tuần {week}", { n: added, week: labelDay(addDays(monday, -7), locale) }) + locked
      : t("Tuần trước chưa có thực đơn, hoặc tuần này đã có đủ các món đó");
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
  const t = await getExtracted();
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  const xr = (rows: { row: number; message: string }[] | undefined) => rows?.map((r) => ({ ...r, message: x(r.message) }));
  const intent = formData.get("intent") === "publish" ? "publish" : "check";
  const files = [...formData.getAll("upload"), ...formData.getAll("photos")].filter((f): f is File => f instanceof File && f.size > 0);
  const file = files.find(isXlsx);
  if (!file) return { ok: false, message: t("Chưa có file Excel (.xlsx) thực đơn") };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: t("File Excel quá lớn (tối đa 2 MB)") };

  let photos: { saved: string[]; unmatched: string[] } | undefined;
  if (intent === "check") {
    const images = files.filter((f) => f !== file && isImageFile(f));
    if (images.length > MAX_PHOTOS) return { ok: false, message: t("Gửi tối đa {n, number} ảnh mỗi lần", { n: MAX_PHOTOS }) };
    if (images.length) {
      try {
        photos = await attachPhotosByName(db, images);
      } catch (e) {
        if (e instanceof OrderError) return { ok: false, message: x(e.message) };
        throw e;
      }
    }
  }

  const { rows, errors, skipped: rawSkipped } = await parseMenuWorkbook(await file.arrayBuffer());
  const skipped = rawSkipped.map(x);
  if (errors.length) return { ok: false, message: t("File có lỗi, sửa rồi tải lại"), rows: xr(errors), fileName: file.name, photos, skipped };
  const plan = await planMenuImport(db, { rows });
  const base = { plan, fileName: file.name, dishCount: rows.length, photos, skipped };
  if (plan.errors.length) {
    return { ok: false, message: t("File có lỗi, sửa rồi kiểm tra lại"), rows: xr(plan.errors), ...base };
  }
  if (intent === "check") {
    return { ok: true, message: t("Kiểm tra xong, chưa đăng"), ...base };
  }
  try {
    const r = await importMenu(db, { rows, actorId: staff.id });
    refresh();
    return {
      ok: true,
      ...base,
      published: { added: r.added, removed: r.removed, flagged: r.flagged, newDishes: r.newDishes },
      message: t("Đã đăng {n, plural, other {# bữa}}: thêm {added, plural, other {# món}}, bỏ {removed, plural, other {# món}}", { n: r.slots, added: r.added, removed: r.removed }) + (r.newDishes ? `, ${t("{n, plural, other {# món}} mới vào danh mục", { n: r.newDishes })}` : ""),
    };
  } catch (e) {
    if (e instanceof OrderError) {
      const rows = (e.details as { errors?: { row: number; message: string }[] } | undefined)?.errors;
      return { ok: false, message: x(e.message), rows: xr(rows), ...base };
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
  const t = await getExtracted();
  return runAction(async () => {
    const dish = await createDish(db, dishInput(formData), { channel: "KITCHEN", userId: staff.id });
    await savePhotoFrom(formData, dish.id);
    const back = String(formData.get("back") ?? "");
    return { message: t("Đã thêm món \"{dish}\"", { dish: dish.name }), href: back.startsWith("/kitchen/") ? back : undefined };
  });
}

export async function updateDishAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  return runAction(async () => {
    const id = z.coerce.number().int().positive().parse(formData.get("id"));
    const dish = await updateDish(db, id, dishInput(formData), { channel: "KITCHEN", userId: staff.id });
    await savePhotoFrom(formData, dish.id);
    if (formData.get("removePhoto") === "1") await deleteDishPhoto(db, dish.id);
    const back = String(formData.get("back") ?? "");
    return { message: t("Đã lưu \"{dish}\"", { dish: dish.name }), href: back.startsWith("/kitchen/") ? back : undefined };
  });
}

/**
 * Gắn thẻ thành phần ngay trên bảng danh mục, một hoặc nhiều món một lần.
 * mode=set: đặt đúng các thẻ gửi lên (rỗng = "Không có"); mode=add: thêm một thẻ; mode=remove: bỏ một thẻ.
 */
export async function setDishTraitsAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  const t = await getExtracted();
  const locale = await getLocale();
  return runAction(async () => {
    const ids = z.array(z.coerce.number().int().positive()).min(1, t("Chưa chọn món")).max(200).parse(formData.getAll("id"));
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
    const what = mode === "set" && !traits.length ? t("Không có thành phần cần báo") : traits.map((c) => tr(locale, TRAIT_LABEL[c])).join(", ");
    return dishes.length > 1 ? t("Đã gắn \"{what}\" cho {n, plural, other {# món}}", { what, n: dishes.length }) : mode === "remove" ? t("Đã bỏ thẻ {what}", { what }) : t("Đã lưu thẻ: {what}", { what: what || t("Không có") });
  });
}
