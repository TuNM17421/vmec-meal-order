import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { lastServedMeal, rateMeal, rateableMeals, saveTray, scrubComment, trayList, weeklyReport } from "@/server/feedback";
import { saveOrder } from "@/server/orders";
import { BEFORE_ALL_CUTOFFS, DAY, db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const now = BEFORE_ALL_CUTOFFS;
/** 12:00 giờ VN ngày 1/12: đã phát sáng và trưa, chưa phát tối. */
const noon = new Date("2026-12-01T05:00:00Z");

async function order(admissionId: number, meal: "SANG" | "TRUA" | "TOI", dishId: number) {
  return saveOrder(db, { admissionId, serviceDate: DAY, meal, expectedVersion: null, patient: { dishId }, actor: { channel: "QR" }, now });
}

/** PVP đã giao mọi suất (thu khay chỉ với suất đã giao). */
const delivered = () => db.mealOrder.updateMany({ data: { deliveryStatus: "DELIVERED", deliveredAt: noon } });

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("thu khay (PVP-03)", () => {
  it("chỉ thu khay sau giờ phát, ăn hết thì bỏ lý do, ghi lại thì sửa", async () => {
    const a = await order(fx.admissions.a.id, "TRUA", fx.dishes.com.id);
    const t = await order(fx.admissions.a.id, "TOI", fx.dishes.com.id);
    const dep = fx.rooms.room501.departmentId;
    // Chưa giao thì chưa có khay để thu.
    expect((await trayList(db, { departmentId: dep, date: DAY, meal: "TRUA", now: noon })).rows).toEqual([]);
    await expectCode(saveTray(db, { orderId: a.orderId, level: "ALL", now: noon }), "NOT_SERVED");
    await delivered();

    const list = await trayList(db, { departmentId: dep, date: DAY, meal: "TRUA", now: noon });
    expect(list.served).toBe(true);
    expect(list.rows).toMatchObject([{ orderId: a.orderId, roomCode: "501", dish: "Cơm", level: null }]);

    await expectCode(saveTray(db, { orderId: t.orderId, level: "ALL", now: noon }), "NOT_SERVED");
    await saveTray(db, { orderId: a.orderId, level: "ALL", reasons: ["NHAT"], actorId: 3, now: noon });
    expect(await db.trayFeedback.findUniqueOrThrow({ where: { orderId: a.orderId } })).toMatchObject({ eatenLevel: "ALL", reasons: [], collectedById: 3 });

    await saveTray(db, { orderId: a.orderId, level: "LITTLE", reasons: ["NHAT", "LA", "NHAT"], now: noon });
    expect(await db.trayFeedback.count()).toBe(1);
    expect((await trayList(db, { departmentId: dep, date: DAY, meal: "TRUA", now: noon })).rows[0]).toMatchObject({ level: "LITTLE", reasons: ["NHAT"] });
  });

  it("bữa gần nhất đã phát", () => {
    expect(lastServedMeal(noon)).toEqual({ date: DAY, meal: "TRUA" });
    expect(lastServedMeal(new Date("2026-12-02T00:00:00Z"))).toEqual({ date: "2026-12-02", meal: "SANG" });
    expect(lastServedMeal(new Date("2026-11-30T22:00:00Z"))).toEqual({ date: "2026-11-30", meal: "TOI" });
  });
});

describe("đánh giá của người nhà", () => {
  it("chỉ đánh giá bữa đã phát của chính mình, che số điện thoại, gửi lại thì sửa", async () => {
    const s = await order(fx.admissions.a.id, "SANG", fx.dishes.pho.id);
    const t = await order(fx.admissions.a.id, "TOI", fx.dishes.com.id);
    const other = await order(fx.admissions.b.id, "SANG", fx.dishes.pho.id);

    expect((await rateableMeals(db, { admissionId: fx.admissions.a.id, now: noon })).map((m) => m.orderId)).toEqual([s.orderId]);
    await expectCode(rateMeal(db, { admissionId: fx.admissions.a.id, orderId: t.orderId, stars: 5, now: noon }), "NOT_RATEABLE");
    await expectCode(rateMeal(db, { admissionId: fx.admissions.a.id, orderId: other.orderId, stars: 5, now: noon }), "NOT_RATEABLE");

    await rateMeal(db, { admissionId: fx.admissions.a.id, orderId: s.orderId, stars: 2, tags: ["NGUOI", "XYZ"], comment: "Phở nguội, gọi 0912 345 678", now: noon });
    await rateMeal(db, { admissionId: fx.admissions.a.id, orderId: s.orderId, stars: 3, tags: ["NGUOI"], comment: "Phở nguội, gọi 0912 345 678", now: noon });
    expect(await db.mealRating.findMany()).toMatchObject([{ stars: 3, tags: ["NGUOI"], comment: "Phở nguội, gọi ***" }]);

    // Quá 2 ngày thì không đánh giá được nữa.
    expect(await rateableMeals(db, { admissionId: fx.admissions.a.id, now: new Date("2026-12-03T05:00:00Z") })).toEqual([]);
  });

  it("che chuỗi số dài, giữ số ngắn", () => {
    expect(scrubComment("  ")).toBeNull();
    expect(scrubComment("Thêm 2 suất")).toBe("Thêm 2 suất");
    expect(scrubComment("PID 12345678901")).toBe("PID ***");
  });
});

describe("báo cáo tuần (BEP-05)", () => {
  it("tỷ lệ ăn hết, bỏ thừa, chưa ghi và lý do theo món", async () => {
    const a = await order(fx.admissions.a.id, "TRUA", fx.dishes.com.id);
    const b = await order(fx.admissions.b.id, "TRUA", fx.dishes.com.id);
    const c = await order(fx.admissions.a.id, "SANG", fx.dishes.pho.id);
    await order(fx.admissions.b.id, "SANG", fx.dishes.chao.id);
    await order(fx.admissions.a.id, "TOI", fx.dishes.com.id); // chưa phát, không tính
    await delivered();
    await saveTray(db, { orderId: a.orderId, level: "HALF", reasons: ["NHAT"], now: noon });
    await saveTray(db, { orderId: b.orderId, level: "LITTLE", reasons: ["NHAT", "DAI"], now: noon });
    await saveTray(db, { orderId: c.orderId, level: "ALL", now: noon });
    await rateMeal(db, { admissionId: fx.admissions.a.id, orderId: c.orderId, stars: 4, tags: ["NGON"], comment: "Ngon", now: noon });

    const r = await weeklyReport(db, { monday: "2026-11-30", now: noon });
    expect(r).toMatchObject({ served: 4, collected: 3, pctAll: 25, pctWaste: 50, pctMissing: 25 });
    expect(r.dishes).toEqual([
      { name: "Cơm", served: 2, collected: 2, waste: 2, pctWaste: 100, reasons: [{ label: "Nhạt", count: 2 }, { label: "Dai, cứng", count: 1 }] },
      { name: "Phở", served: 1, collected: 1, waste: 0, pctWaste: 0, reasons: [] },
    ]);
    expect(r.ratings).toMatchObject({ count: 1, average: 4, stars: [0, 0, 0, 1, 0], tags: [{ code: "NGON", count: 1 }], comments: [{ roomCode: "501", comment: "Ngon", stars: 4 }] });
  });
});
