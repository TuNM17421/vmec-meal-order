import { beforeEach, describe, expect, it } from "vitest";
import { mealOptions } from "@/server/options";
import { kitchenBoard } from "@/server/rounds";
import { planMenuImport } from "@/server/menu";
import { saveOrder } from "@/server/orders";
import { BEFORE_ALL_CUTOFFS, DAY, NEXT_DAY, db, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const suggest = (id: number, traits: string[]) => db.dish.update({ where: { id }, data: { traitsSuggested: traits, traitsSuggestedAt: new Date() } });

describe("cảnh báo kiêng khem có gợi ý AI", () => {
  beforeEach(async () => {
    fx = await seedFixture();
  });

  it("mâm có món chưa gắn thẻ nhưng AI gợi ý bò: lựa chọn mang thẻ 'có thể', không thành thẻ chắc", async () => {
    await suggest(fx.dishes.thit.id, ["BO", "MAN"]);
    const tray = (await mealOptions(db, { date: DAY, track: "CHUNG", meals: ["TRUA"] })).get("TRUA")!.find((o) => o.kind === "MAM")!;
    expect(tray).toMatchObject({ traits: [], tagged: false, maybe: ["BO", "MAN"] });
    // Bếp gắn thẻ rồi thì gợi ý không còn tính.
    await db.dish.update({ where: { id: fx.dishes.thit.id }, data: { traits: ["LON"], traitsSet: true } });
    const again = (await mealOptions(db, { date: DAY, track: "CHUNG", meals: ["TRUA"] })).get("TRUA")!.find((o) => o.kind === "MAM")!;
    expect(again.maybe).toEqual([]);
  });

  it("bảng điều phối: phiếu có món trùng kiêng lên đầu, ghi rõ thành phần; mức có thể ghi riêng", async () => {
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { restrictions: ["KIENG_BO", "KHONG_CAY"] } });
    await db.admission.update({ where: { id: fx.admissions.b.id }, data: { restrictions: ["KIENG_HAI_SAN"] } });
    await db.dish.update({ where: { id: fx.dishes.thit.id }, data: { traits: ["BO"], traitsSet: true } });
    await suggest(fx.dishes.canh.id, ["CAY"]);
    for (const a of [fx.admissions.a, fx.admissions.b]) {
      await saveOrder(db, { admissionId: a.id, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id, tags: [] }, actor: { channel: "QR" }, now: BEFORE_ALL_CUTOFFS });
    }
    const b = await kitchenBoard(db, { date: DAY, meal: "TRUA", now: BEFORE_ALL_CUTOFFS });
    expect(b.notes.map((n) => n.roomCode)).toEqual(["501", "502"]);
    expect(b.notes[0]).toMatchObject({ clash: ["Thịt kho: có thịt bò"], maybe: ["Canh rau: có thể cay, bếp chưa xác nhận"] });
    expect(b.notes[1]).toMatchObject({ clash: [], maybe: [] });
  });

  it("đăng thực đơn: báo số bệnh nhân đang nằm trùng kiêng với món mới đưa vào bữa", async () => {
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { restrictions: ["KIENG_BO"] } });
    const bo = await db.dish.create({ data: { name: "Bò xào", category: "man", traits: ["BO"], traitsSet: true } });
    const tom = await db.dish.create({ data: { name: "Tôm rim", category: "man", traitsSuggested: ["BO"], traitsSuggestedAt: new Date() } });
    const plan = await planMenuImport(db, {
      now: BEFORE_ALL_CUTOFFS,
      rows: ["Thịt kho", bo.name, tom.name].map((dishName, i) => ({ row: i + 2, serviceDate: NEXT_DAY, meal: "TRUA" as const, track: "CHUNG" as const, dishName })),
    });
    expect(plan.clashes).toEqual([
      { serviceDate: NEXT_DAY, meal: "TRUA", track: "CHUNG", dish: "Bò xào", restriction: "Kiêng bò", patients: 1, maybe: false },
      { serviceDate: NEXT_DAY, meal: "TRUA", track: "CHUNG", dish: "Tôm rim", restriction: "Kiêng bò", patients: 1, maybe: true },
    ]);
  });
});
