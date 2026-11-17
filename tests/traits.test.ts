import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDish, updateDish } from "@/server/menu";
import { mealOptions } from "@/server/options";
import { mergeTraits, traitConflicts } from "@/server/traits";
import { DAY, db, seedFixture } from "./helpers";

beforeEach(async () => {
  await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("thẻ thành phần của món", () => {
  it("khớp thẻ với mục kiêng; Ăn chay trùng khi món không có thẻ Chay được; món chưa gắn thẻ thì không báo", () => {
    const tomBo = { traits: ["HAI_SAN", "BO"], tagged: true };
    expect(traitConflicts(tomBo, ["KIENG_HAI_SAN", "KIENG_BO", "KHONG_CAY"])).toEqual(["Có hải sản", "Có thịt bò"]);
    expect(traitConflicts({ traits: ["LON", "MAN", "NHIEU_MO", "CAY"], tagged: true }, ["HALAL", "AN_NHAT", "KHONG_MO", "KHONG_CAY"])).toEqual([
      "Có thịt lợn",
      "Món mặn",
      "Nhiều mỡ",
      "Món cay",
    ]);
    expect(traitConflicts({ traits: [], tagged: true }, ["CHAY"])).toEqual(["Không phải món chay"]);
    expect(traitConflicts({ traits: ["CHAY"], tagged: true }, ["CHAY"])).toEqual([]);
    expect(traitConflicts({ traits: [], tagged: false }, ["CHAY", "KIENG_BO"])).toEqual([]);
    // Suất cơm mới gắn thẻ một phần: thẻ đã biết vẫn báo, riêng "không chay" thì chưa kết luận được.
    expect(traitConflicts({ traits: ["BO"], tagged: false }, ["CHAY", "KIENG_BO"])).toEqual(["Có thịt bò"]);
  });

  it("suất cơm gộp thẻ các món; chay chỉ khi mọi món chay; chưa gắn đủ thì suất cơm là chưa gắn thẻ", () => {
    expect(mergeTraits([{ traits: ["CHAY"], tagged: true }, { traits: ["BO"], tagged: true }])).toEqual({ traits: ["BO"], tagged: true });
    expect(mergeTraits([{ traits: ["CHAY", "CAY"], tagged: true }, { traits: ["CHAY"], tagged: true }])).toEqual({ traits: ["CAY", "CHAY"], tagged: true });
    expect(mergeTraits([{ traits: ["HAI_SAN"], tagged: true }, { traits: [], tagged: false }]).tagged).toBe(false);
  });

  it("bếp gắn thẻ ở danh mục món; sửa món không gửi thẻ thì giữ nguyên; suất cơm trong thực đơn mang thẻ gộp", async () => {
    const d = await createDish(db, { name: "Bún bò Huế", category: "bun" });
    expect([d.traits, d.traitsSet]).toEqual([[], false]);
    const t = await updateDish(db, d.id, { name: "Bún bò Huế", category: "bun", traits: ["CAY", "BO"] });
    expect([t.traits, t.traitsSet]).toEqual([["BO", "CAY"], true]);
    const u = await updateDish(db, d.id, { name: "Bún bò Huế cay", category: "bun" });
    expect(u.traits).toEqual(["BO", "CAY"]);
    expect((await updateDish(db, d.id, { name: "Bún bò Huế", category: "bun", traits: [] })).traitsSet).toBe(true);

    await db.dish.updateMany({ where: { name: "Thịt kho" }, data: { traits: ["LON", "MAN"], traitsSet: true } });
    const trua = (await mealOptions(db, { date: DAY, track: "CHUNG" })).get("TRUA")!;
    expect(trua[0]).toMatchObject({ kind: "MAM", traits: ["LON", "MAN"], tagged: false });
    await db.dish.updateMany({ where: { name: "Canh rau" }, data: { traits: ["CHAY"], traitsSet: true } });
    const again = (await mealOptions(db, { date: DAY, track: "CHUNG" })).get("TRUA")!;
    expect(again[0]).toMatchObject({ kind: "MAM", traits: ["LON", "MAN"], tagged: true });
  });
});
