// Ảnh món: cắt khung 4:3, đổi sang WebP 3 cỡ, lưu trong thư mục storage/ trên máy (không đưa lên dịch vụ ngoài).
// Ảnh chỉ là ảnh món ăn, không có dữ liệu người bệnh.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp, { type Sharp } from "sharp";
import type { PrismaClient } from "@prisma/client";
import { OrderError } from "./errors";
import { normalizeDishName } from "./menu";

type Db = PrismaClient;

export const PHOTO_WIDTHS = [160, 640, 1280] as const;
export type PhotoWidth = (typeof PHOTO_WIDTHS)[number];
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif)$/i;

export function photoDir(): string {
  // turbopackIgnore: thư mục ảnh nằm ngoài mã nguồn, không cần đóng gói khi build.
  return path.resolve(/*turbopackIgnore: true*/ process.env.PHOTO_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), "storage", "anh-mon"));
}

function photoFile(dishId: number, width: PhotoWidth) {
  return path.join(photoDir(), `${dishId}-${width}.webp`);
}

/** URL ảnh món cho thẻ img; null khi chưa có ảnh. */
export function photoUrl(dish: { id: number; photoVersion: number | null }, width: PhotoWidth = 160): string | null {
  return dish.photoVersion ? `/api/v1/dish-photos/${dish.id}?width=${width}&v=${dish.photoVersion}` : null;
}

export function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || IMAGE_EXT.test(file.name);
}

/** Tên món suy từ tên file ảnh: "Cơm gà luộc.jpg" → "Cơm gà luộc". */
export function dishNameFromFile(fileName: string): string {
  return path.basename(fileName).replace(/\.[^.]+$/, "").replace(/[_]+/g, " ");
}

export async function saveDishPhoto(db: Db, params: { dishId: number; data: ArrayBuffer }): Promise<void> {
  if (params.data.byteLength > MAX_PHOTO_BYTES) throw new OrderError("IMPORT_INVALID", "Ảnh quá lớn (tối đa 8 MB)");
  const dish = await db.dish.findUnique({ where: { id: params.dishId } });
  if (!dish) throw new OrderError("DISH_NOT_FOUND", "Không tìm thấy món");
  let base: Sharp;
  try {
    // rotate() theo EXIF để ảnh chụp từ máy tính bảng không bị xoay ngang; bỏ metadata (vị trí, máy chụp).
    base = sharp(Buffer.from(params.data)).rotate();
    await base.metadata();
  } catch {
    throw new OrderError("IMPORT_INVALID", "File không phải ảnh đọc được");
  }
  await mkdir(photoDir(), { recursive: true });
  for (const w of PHOTO_WIDTHS) {
    const out = await base
      .clone()
      .resize({ width: w, height: Math.round((w * 3) / 4), fit: "cover", position: "attention", withoutEnlargement: false })
      .webp({ quality: 78 })
      .toBuffer();
    await writeFile(photoFile(dish.id, w), out);
  }
  await db.dish.update({ where: { id: dish.id }, data: { photoVersion: (dish.photoVersion ?? 0) + 1 } });
}

export async function deleteDishPhoto(db: Db, dishId: number): Promise<void> {
  for (const w of PHOTO_WIDTHS) await rm(photoFile(dishId, w), { force: true });
  await db.dish.update({ where: { id: dishId }, data: { photoVersion: null } });
}

export async function readDishPhoto(dishId: number, width: PhotoWidth): Promise<Buffer | null> {
  try {
    return await readFile(photoFile(dishId, width));
  } catch {
    return null;
  }
}

/**
 * Gắn nhiều ảnh cùng lúc (bước 1 đăng thực đơn): tên file trùng tên món trong danh mục.
 * Trả về tên các file không khớp món nào.
 */
export async function attachPhotosByName(db: Db, files: File[]): Promise<{ saved: string[]; unmatched: string[] }> {
  const dishes = await db.dish.findMany();
  const byName = new Map(dishes.map((d) => [normalizeDishName(d.name), d]));
  const saved: string[] = [];
  const unmatched: string[] = [];
  for (const f of files) {
    const dish = byName.get(normalizeDishName(dishNameFromFile(f.name)));
    if (!dish) {
      unmatched.push(f.name);
      continue;
    }
    await saveDishPhoto(db, { dishId: dish.id, data: await f.arrayBuffer() });
    saved.push(dish.name);
  }
  return { saved, unmatched };
}
