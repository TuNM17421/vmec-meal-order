import { beforeEach, describe, expect, it } from "vitest";
import { acceptDishSuggestions, applyNamedSuggestions, dismissDishSuggestions, suggestDishTraits, suggestForNames } from "@/server/ai-dishes";
import { db, seedFixture } from "./helpers";
import { fakeAi } from "./ai-fake";

/** AI giả: món có chữ "bò" thì thẻ BO, còn lại không thẻ; trả theo số thứ tự trong danh sách gửi đi. */
const bo = () =>
  fakeAi((body) => {
    const lines = body.messages[0].content.split("\n").filter((l) => /^\d+\. /.test(l));
    return {
      items: lines.map((l) => {
        const [i, name] = [Number(l.split(".")[0]), l.slice(l.indexOf(" ") + 1)];
        return { i, category: "man", traits: /bò/i.test(name) ? ["BO"] : [], diets: ["BT", "LA_CODE"], unsure: /đặc biệt/.test(name) };
      }),
    };
  });

describe("AI gợi ý thẻ món", () => {
  beforeEach(seedFixture);

  it("chỉ gửi tên món và danh mục; lưu gợi ý chờ duyệt, không đổi thẻ thật", async () => {
    await db.dish.create({ data: { name: "Bò xào rau củ", category: "khac" } });
    const f = bo();
    const n = await suggestDishTraits(db, { client: f.client });
    const untagged = await db.dish.count({ where: { mamTrack: null, traitsSet: false } });
    expect(n).toBe(untagged);
    const prompt = f.bodies()[0].messages[0].content;
    expect(prompt).toContain("Bò xào rau củ");
    expect(prompt).not.toMatch(/Bệnh nhân|PH\d/);
    const d = await db.dish.findUniqueOrThrow({ where: { name: "Bò xào rau củ" } });
    expect(d).toMatchObject({ traits: [], traitsSet: false, traitsSuggested: ["BO"], categorySuggested: "man", dietsSuggested: ["BT"] });
    expect(d.traitsSuggestedAt).not.toBeNull();
    // Lần sau không hỏi lại món đã có gợi ý.
    expect(await suggestDishTraits(db, { client: bo().client })).toBe(0);
  });

  it("nhận gợi ý thì chép sang thẻ thật; món bếp đã tự gắn thì giữ thẻ của bếp", async () => {
    const a = await db.dish.create({ data: { name: "Bò kho", category: "khac" } });
    const b = await db.dish.create({ data: { name: "Gà luộc", category: "khac", diets: ["BT"] } });
    await suggestDishTraits(db, { ids: [a.id, b.id], client: bo().client });
    await db.dish.update({ where: { id: b.id }, data: { traits: ["GA"], traitsSet: true } });
    expect(await acceptDishSuggestions(db, [a.id, b.id])).toBe(1);
    expect(await db.dish.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ category: "man", traits: ["BO"], traitsSet: true, diets: ["BT"], traitsSuggestedAt: null });
    expect(await db.dish.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ traits: ["GA"], traitsSet: true, traitsSuggestedAt: null });
  });

  it("bỏ gợi ý thì xóa gợi ý, món vẫn chưa gắn thẻ", async () => {
    const a = await db.dish.create({ data: { name: "Bò nướng", category: "khac" } });
    await suggestDishTraits(db, { ids: [a.id], client: bo().client });
    await dismissDishSuggestions(db, [a.id]);
    expect(await db.dish.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ traitsSet: false, traitsSuggested: [], traitsSuggestedAt: null });
  });

  it("món mới trong file: nhận tất cả thì gắn luôn, không thì chờ duyệt; mã lạ bị bỏ", async () => {
    const s = await suggestForNames(db, ["Bò sốt vang", "Món đặc biệt"], bo().client);
    expect(s).toHaveLength(2);
    expect(s[1].unsure).toBe(true);
    const x = await db.dish.create({ data: { name: "Bò sốt vang", category: "khac" } });
    const y = await db.dish.create({ data: { name: "Món đặc biệt", category: "khac" } });
    await applyNamedSuggestions(db, [{ name: "Bò sốt vang", id: x.id }], [{ ...s[0], category: "khong-co", diets: ["BT", "ZZ"] }], true);
    expect(await db.dish.findUniqueOrThrow({ where: { id: x.id } })).toMatchObject({ category: "khac", traits: ["BO"], traitsSet: true, diets: ["BT"] });
    await applyNamedSuggestions(db, [{ name: "món đặc biệt", id: y.id }], s, false);
    expect(await db.dish.findUniqueOrThrow({ where: { id: y.id } })).toMatchObject({ traitsSet: false, suggestUnsure: true, categorySuggested: "man" });
  });

  it("AI lỗi thì không đổi gì", async () => {
    const boom = fakeAi(() => {
      throw new Error("mạng");
    });
    expect(await suggestDishTraits(db, { client: boom.client })).toBe(0);
    expect(await db.dish.count({ where: { traitsSuggestedAt: { not: null } } })).toBe(0);
  });
});
