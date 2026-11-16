import { beforeEach, describe, expect, it } from "vitest";
import { createWeekSummary, getWeekSummary, summaryInput, verifyLines } from "@/server/ai-summary";
import { weeklyReport } from "@/server/feedback";
import { addDays, toServiceDate } from "@/server/time";
import { db, seedFixture } from "./helpers";
import { fakeAi } from "./ai-fake";

const MONDAY = "2026-11-30";
const NOW = new Date("2026-12-08T03:00:00Z");
type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;

/** 7 ngày × 2 bệnh nhân bữa sáng: Phở 14 suất, thu 10 khay, 4 khay bỏ thừa vì nhạt. Cháo 2 khay (dưới ngưỡng). */
async function seedWeek() {
  let n = 0;
  for (let i = 0; i < 7; i++) {
    for (const a of [fx.admissions.a, fx.admissions.b]) {
      const dish = i === 6 ? fx.dishes.chao : fx.dishes.pho;
      const o = await db.mealOrder.create({
        data: { admissionId: a.id, roomId: a.roomId, serviceDate: toServiceDate(addDays(MONDAY, i)), meal: "SANG", lines: { create: { kind: "PATIENT", dishId: dish.id, quantity: 1 } } },
      });
      if (dish === fx.dishes.chao) {
        await db.trayFeedback.create({ data: { orderId: o.id, eatenLevel: "ALL" } });
      } else if (n++ < 10) {
        await db.trayFeedback.create({ data: { orderId: o.id, eatenLevel: n <= 4 ? "HALF" : "ALL", reasons: n <= 4 ? ["NHAT"] : [] } });
      }
    }
  }
}

describe("AI tóm tắt phản hồi tuần", () => {
  beforeEach(async () => {
    fx = await seedFixture();
    await seedWeek();
  });

  it("chỉ gửi số liệu gộp; bỏ món dưới 5 khay; không có mã phòng", async () => {
    const input = summaryInput(await weeklyReport(db, { monday: MONDAY, now: NOW }));
    expect(input.dishes).toEqual([{ name: "Phở", collected: 10, waste: 4, pctWaste: 40, reasons: [{ label: "Nhạt", count: 4 }] }]);
    expect(JSON.stringify(input)).not.toMatch(/50[12]|Bệnh nhân/);
  });

  it("bỏ câu sai tên món hoặc sai con số", async () => {
    const input = summaryInput(await weeklyReport(db, { monday: MONDAY, now: NOW }));
    const { kept, dropped } = verifyLines(input, [
      { text: "Phở bỏ thừa 40%, 4 khay vì nhạt.", dish: "Phở" },
      { text: "Phở bỏ thừa 45%.", dish: "Phở" },
      { text: "Bún chả bỏ thừa 40%.", dish: "Bún chả" },
      { text: "Cháo được ăn hết 2 khay.", dish: "Cháo" },
      { text: "Món khác bỏ thừa 4 khay.", dish: "Phở" },
      { text: "Tuần này thu 12 khay.", dish: "Tổng" },
    ]);
    expect(kept.map((k) => k.text)).toEqual(["Phở bỏ thừa 40%, 4 khay vì nhạt.", "Tuần này thu 12 khay."]);
    expect(dropped).toBe(4);
  });

  it("tạo và lưu tóm tắt; tạo lại thì ghi đè", async () => {
    const f = fakeAi(() => ({
      bullets: [
        { text: "Phở bỏ thừa 40% (4 trên 10 khay), lý do chính là nhạt.", dish: "Phở" },
        { text: "Phở bỏ thừa 99%.", dish: "Phở" },
      ],
      actions: [{ text: "Nêm Phở đậm hơn một chút.", dish: "Phở" }],
    }));
    const row = await createWeekSummary(db, { monday: MONDAY, now: NOW, client: f.client });
    expect(row?.dropped).toBe(1);
    expect(f.bodies()[0].model).toBe("claude-sonnet-5-5");
    const s = await getWeekSummary(db, MONDAY);
    expect(s?.content.bullets).toHaveLength(1);
    expect(s?.content.actions).toHaveLength(1);
    const g = fakeAi(() => ({ bullets: [{ text: "Phở thu 10 khay.", dish: "Phở" }], actions: [] }));
    await createWeekSummary(db, { monday: MONDAY, now: NOW, client: g.client });
    expect((await getWeekSummary(db, MONDAY))?.content.bullets.map((b) => b.text)).toEqual(["Phở thu 10 khay."]);
  });

  it("AI viết toàn câu sai thì không lưu", async () => {
    const f = fakeAi(() => ({ bullets: [{ text: "Canh rau bỏ thừa 80%.", dish: "Canh rau" }], actions: [] }));
    expect(await createWeekSummary(db, { monday: MONDAY, now: NOW, client: f.client })).toBeNull();
    expect(await getWeekSummary(db, MONDAY)).toBeNull();
  });
});
