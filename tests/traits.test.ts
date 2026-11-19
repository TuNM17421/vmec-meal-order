import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createDish, updateDish } from "@/server/menu";
import { mealOptions } from "@/server/options";
import { maybeConflicts, mergeTraits, safeAlternatives, traitConflicts } from "@/server/traits";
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
    expect(mergeTraits([{ traits: ["CHAY"], tagged: true }, { traits: ["BO"], tagged: true }])).toEqual({ traits: ["BO"], tagged: true, maybe: [] });
    expect(mergeTraits([{ traits: ["CHAY", "CAY"], tagged: true }, { traits: ["CHAY"], tagged: true }])).toEqual({ traits: ["CAY", "CHAY"], tagged: true, maybe: [] });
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

describe("cảnh báo mức có thể theo gợi ý AI", () => {
  it("món chưa gắn thẻ có gợi ý bò: cảnh báo nhẹ, không thành cảnh báo chắc", () => {
    const d = { traits: [], tagged: false, maybe: ["BO", "MAN"] };
    expect(maybeConflicts(d, ["KIENG_BO", "AN_NHAT", "CHAY"])).toEqual(["Có thể có thịt bò, bếp chưa xác nhận", "Có thể mặn, bếp chưa xác nhận"]);
  });
  it("mâm: chỉ lấy gợi ý của món chưa gắn thẻ; mục đã cảnh báo chắc thì không nhắc lại", () => {
    const m = mergeTraits([
      { traits: ["BO"], tagged: true, maybe: ["HAI_SAN"] },
      { traits: [], tagged: false, maybe: ["BO", "CAY"] },
    ]);
    expect(m.maybe).toEqual(["BO", "CAY"]);
    expect(maybeConflicts(m, ["KIENG_BO", "KHONG_CAY"])).toEqual(["Có thể cay, bếp chưa xác nhận"]);
  });
  it("món thay: chỉ món đã gắn thẻ, không trùng kiêng, hợp chế độ", () => {
    const list = [
      { dishId: 1, traits: ["BO"], tagged: true, diets: [] },
      { dishId: 2, traits: ["GA"], tagged: true, diets: ["GM"] },
      { dishId: 3, traits: [], tagged: false, diets: [] },
      { dishId: 4, traits: ["GA"], tagged: true, diets: [] },
    ];
    expect(safeAlternatives(list, ["KIENG_BO"], { dietCode: "BT" }).map((d) => d.dishId)).toEqual([4]);
  });
});
