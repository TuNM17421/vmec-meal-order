import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { canDeliver, currentDeliveryMeal, deliveryList, markDelivery } from "@/server/delivery";
import { saveOrder } from "@/server/orders";
import { saveTray } from "@/server/feedback";
import { kitchenBoard } from "@/server/rounds";
import { listActivity } from "@/server/activity";
import { BEFORE_ALL_CUTOFFS, DAY, db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
let pvp1: number;
let pvp2: number;
/** 10:40 giờ VN 1/12: còn 20 phút tới giờ phát trưa (11:00), đã mở giao bữa trưa. */
const t1040 = new Date("2026-12-01T03:40:00Z");
/** 10:20: chưa tới 30 phút trước giờ phát. */
const t1020 = new Date("2026-12-01T03:20:00Z");
const t1200 = new Date("2026-12-01T05:00:00Z");

beforeEach(async () => {
  fx = await seedFixture();
  const mk = (username: string, displayName: string) => db.staffUser.create({ data: { username, displayName, role: "PVP", passwordHash: "x" } });
  pvp1 = (await mk("pvp01", "PVP 01")).id;
  pvp2 = (await mk("pvp02", "PVP 02")).id;
});
afterAll(async () => {
  await db.$disconnect();
});

async function lunch(admissionId: number, guests: { dishId: number; quantity: number }[] = []) {
  return saveOrder(db, { admissionId, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, guests, actor: { channel: "QR" }, now: BEFORE_ALL_CUTOFFS });
}

describe("giao suất (PVP-06)", () => {
  it("mở 30 phút trước giờ phát tới hết ngày, bữa đang giao là bữa muộn nhất đã mở", () => {
    expect(canDeliver(DAY, "TRUA", t1020)).toBe(false);
    expect(canDeliver(DAY, "TRUA", t1040)).toBe(true);
    expect(canDeliver(DAY, "TRUA", new Date("2026-12-01T16:59:00Z"))).toBe(true);
    expect(canDeliver(DAY, "TRUA", new Date("2026-12-01T17:00:00Z"))).toBe(false);
    expect(currentDeliveryMeal(t1020)).toEqual({ date: DAY, meal: "SANG" });
    expect(currentDeliveryMeal(t1040)).toEqual({ date: DAY, meal: "TRUA" });
    expect(currentDeliveryMeal(new Date("2026-11-30T22:00:00Z"))).toEqual({ date: DAY, meal: "SANG" });
  });

  it("đã giao, chưa giao được, bỏ đánh dấu: lưu người, giờ, lý do và ghi nhật ký", async () => {
    const a = await lunch(fx.admissions.a.id, [{ dishId: fx.dishes.com.id, quantity: 2 }]);
    const b = await lunch(fx.admissions.b.id);
    const dep = fx.rooms.room501.departmentId;

    await expectCode(markDelivery(db, { orderId: a.orderId, action: "DELIVER", actorId: pvp1, now: t1020 }), "NOT_SERVED");
    const list = await deliveryList(db, { departmentId: dep, date: DAY, meal: "TRUA", now: t1040 });
    expect(list.open).toBe(true);
    expect(list.rows).toMatchObject([
      { roomCode: "501", dish: "Cơm", guests: [{ name: "Cơm", quantity: 2 }], status: null },
      { roomCode: "502", status: null },
    ]);

    expect(await markDelivery(db, { orderId: a.orderId, action: "DELIVER", actorId: pvp1, now: t1040 })).toMatchObject({ status: "DELIVERED", by: "PVP 01", already: false });
    // Máy khác bấm Đã giao sau: giữ người giao đầu, báo lại.
    expect(await markDelivery(db, { orderId: a.orderId, action: "DELIVER", actorId: pvp2, now: t1200 })).toMatchObject({ status: "DELIVERED", by: "PVP 01", already: true, at: t1040.toISOString() });

    await expect(markDelivery(db, { orderId: b.orderId, action: "NOT_DELIVERED", reason: "LA", actorId: pvp2, now: t1040 })).rejects.toThrow("Chọn lý do");
    await markDelivery(db, { orderId: b.orderId, action: "NOT_DELIVERED", reason: "VANG", note: "  đi   chụp phim ", actorId: pvp2, now: t1040 });
    const after = await deliveryList(db, { departmentId: dep, date: DAY, meal: "TRUA", now: t1040 });
    expect(after.rows.map((r) => [r.roomCode, r.status, r.by, r.reason, r.note])).toEqual([
      ["501", "DELIVERED", "PVP 01", null, null],
      ["502", "NOT_DELIVERED", "PVP 02", "VANG", "đi chụp phim"],
    ]);

    await markDelivery(db, { orderId: b.orderId, action: "UNDO", actorId: pvp2, now: t1040 });
    expect(await db.mealOrder.findUniqueOrThrow({ where: { id: b.orderId } })).toMatchObject({ deliveryStatus: null, deliveredById: null, deliveryReason: null });
    const events = await db.orderEvent.findMany({ where: { action: { in: ["DELIVER", "NOT_DELIVERED", "DELIVERY_UNDO"] } }, orderBy: { id: "asc" } });
    expect(events.map((e) => [e.action, e.channel, e.actorId])).toEqual([
      ["DELIVER", "PVP", pvp1],
      ["NOT_DELIVERED", "PVP", pvp2],
      ["DELIVERY_UNDO", "PVP", pvp2],
    ]);
    expect(events[1].reason).toBe("Người bệnh vắng (xét nghiệm, chụp phim): đi chụp phim");

    // Không tính là "đổi sau giờ chốt" ở bảng điều phối; nhật ký có nhãn tiếng Việt.
    expect((await kitchenBoard(db, { date: DAY, meal: "TRUA", now: t1040 })).changed).toEqual([]);
    expect(after.rows.every((r) => !r.lateChange)).toBe(true);
    const log = await listActivity(db, { from: DAY, to: DAY, category: "ORDER" });
    expect(log.rows.map((r) => r.summary.split(" bữa")[0])).toEqual(expect.arrayContaining(["Đã giao suất", "Chưa giao được suất", "Bỏ đánh dấu giao suất"]));
  });

  it("đã thu khay thì không bỏ đánh dấu được", async () => {
    const a = await lunch(fx.admissions.a.id);
    await markDelivery(db, { orderId: a.orderId, action: "DELIVER", actorId: pvp1, now: t1200 });
    await saveTray(db, { orderId: a.orderId, level: "ALL", now: t1200 });
    await expectCode(markDelivery(db, { orderId: a.orderId, action: "UNDO", actorId: pvp1, now: t1200 }), "IN_USE");
    const r = (await deliveryList(db, { departmentId: fx.rooms.room501.departmentId, date: DAY, meal: "TRUA", now: t1200 })).rows[0];
    expect(r).toMatchObject({ status: "DELIVERED", collected: true });
  });
});
