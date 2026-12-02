import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attachPhotosByName, deleteDishPhoto, photoUrl, readDishPhoto, saveDishPhoto } from "@/server/photos";
import { db, expectCode, seedFixture } from "./helpers";

let dir: string;
let fx: Awaited<ReturnType<typeof seedFixture>>;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "anh-mon-"));
  process.env.PHOTO_DIR = dir;
});
beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
  await db.$disconnect();
});

async function jpeg(width: number, height: number): Promise<ArrayBuffer> {
  const buf = await sharp({ create: { width, height, channels: 3, background: "#d9a673" } }).jpeg().toBuffer();
  return new Uint8Array(buf).buffer;
}

describe("ảnh món", () => {
  it("cắt khung 4:3, lưu 3 cỡ WebP và đổi phiên bản để URL mới", async () => {
    await saveDishPhoto(db, { dishId: fx.dishes.com.id, data: await jpeg(1000, 1000) });
    const files = (await readdir(dir)).sort();
    expect(files).toEqual([`${fx.dishes.com.id}-1280.webp`, `${fx.dishes.com.id}-160.webp`, `${fx.dishes.com.id}-640.webp`]);
    const meta = await sharp((await readDishPhoto(fx.dishes.com.id, 640))!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 640, 480]);
    const dish = await db.dish.findUniqueOrThrow({ where: { id: fx.dishes.com.id } });
    expect(photoUrl(dish)).toBe(`/api/v1/dish-photos/${dish.id}?width=160&v=1`);

    await saveDishPhoto(db, { dishId: fx.dishes.com.id, data: await jpeg(800, 600) });
    expect((await db.dish.findUniqueOrThrow({ where: { id: dish.id } })).photoVersion).toBe(2);

    await deleteDishPhoto(db, dish.id);
    expect(await readDishPhoto(dish.id, 160)).toBeNull();
    expect(photoUrl(await db.dish.findUniqueOrThrow({ where: { id: dish.id } }))).toBeNull();
  });

  it("file không phải ảnh thì báo lỗi, không đổi món", async () => {
    await expectCode(saveDishPhoto(db, { dishId: fx.dishes.pho.id, data: new TextEncoder().encode("abc").buffer }), "IMPORT_INVALID");
    expect((await db.dish.findUniqueOrThrow({ where: { id: fx.dishes.pho.id } })).photoVersion).toBeNull();
  });

  it("gắn ảnh hàng loạt theo tên file trùng tên món (không phân biệt hoa thường)", async () => {
    const files = [
      new File([await jpeg(400, 300)], "cơm.JPG", { type: "image/jpeg" }),
      new File([await jpeg(400, 300)], "Món lạ.jpg", { type: "image/jpeg" }),
    ];
    const r = await attachPhotosByName(db, files);
    expect(r).toEqual({ saved: ["Cơm"], unmatched: ["Món lạ.jpg"] });
  });
});
