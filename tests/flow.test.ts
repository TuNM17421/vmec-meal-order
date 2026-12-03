// Kiểm thử trọn luồng một ngày: điều dưỡng nhận bệnh nhân -> người nhà quét QR đặt món -> PVP lấy yêu cầu
// hỏi phòng chưa đặt -> bếp xem bảng điều phối -> chốt, điều dưỡng sửa sau chốt -> PVP thu khay
// -> người nhà đánh giá -> bếp trưởng xem báo cáo tuần -> ra viện, người nhà nhắc hủy bữa chưa chốt.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admitPatient } from "@/server/admissions";
import { openPatientSession, findPatientSession, patientCancel, patientSaveOrder } from "@/server/patient";
import { kitchenBoard, kitchenTickets, pvpSaveRoom, roomTodo, wardMeals } from "@/server/rounds";
import { dischargeAdmission, saveOrder, upcomingOrders } from "@/server/orders";
import { rateMeal, saveTray, trayList, weeklyReport } from "@/server/feedback";
import { deliveryList, markDelivery } from "@/server/delivery";
import { DAY, NEXT_DAY, db, expectCode, seedFixture, P, SIG } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const at = (iso: string) => new Date(iso);
// Giờ Việt Nam = UTC + 7.
const T = {
  admit: at("2026-11-30T09:00:00Z"), // 16:00 30/11
  family: at("2026-11-30T11:00:00Z"), // 18:00 30/11
  rounds: at("2026-11-30T12:00:00Z"), // 19:00 30/11, trước giờ chốt sáng 20:00
  afterLunchCutoff: at("2026-12-01T02:30:00Z"), // 09:30 1/12
  afterLunch: at("2026-12-01T05:30:00Z"), // 12:30 1/12
  evening: at("2026-12-01T13:00:00Z"), // 20:00 1/12
};

beforeAll(async () => {
  fx = await seedFixture();
  // Phòng 503 trống để điều dưỡng nhận người mới.
  await db.room.create({ data: { code: "503", departmentId: fx.rooms.room501.departmentId, qrToken: "token-503" } });
});
afterAll(async () => {
  await db.$disconnect();
});

describe("trọn luồng một ngày", () => {
  let c: { admissionId: number; verifyCode: string };
  let token: string;

  it("1. điều dưỡng nhận bệnh nhân C vào phòng 503 và đưa mã 4 số", async () => {
    const room = await db.room.findUniqueOrThrow({ where: { code: "503" } });
    await expectCode(admitPatient(db, { roomId: room.id, label: "Nguyễn Văn A", ...P(1), dietCode: "BT" }), "INVALID_LABEL");
    c = await admitPatient(db, { roomId: room.id, label: "Bệnh nhân C", ...P(), dietCode: "BT", restrictions: ["KIENG_BO"], now: T.admit });
    expect(c.verifyCode).toMatch(/^\d{4}$/);
  });

  it("2. người nhà quét QR, nhập mã, đặt sáng và trưa kèm 2 suất khách", async () => {
    await expectCode(openPatientSession(db, { qrToken: "token-503", code: c.verifyCode === "0000" ? "1111" : "0000", now: T.family }), "WRONG_CODE");
    token = (await openPatientSession(db, { qrToken: "token-503", code: c.verifyCode, now: T.family })).token;
    const p = await findPatientSession(db, { qrToken: "token-503", token, now: T.family });
    expect(p).toMatchObject({ roomCode: "503", label: "Bệnh nhân C", restrictions: ["KIENG_BO"] });
    for (const [meal, dishId, guests] of [
      ["SANG", fx.dishes.pho.id, []],
      ["TRUA", fx.dishes.com.id, [{ dishId: fx.dishes.com.id, quantity: 2 }]],
    ] as const) {
      await patientSaveOrder(db, {
        admissionId: c.admissionId, serviceDate: DAY, meal, expectedVersion: null, patientDishId: dishId,
        tags: ["KIENG_BO"], guests: [...guests], signature: guests.length ? SIG : null, now: T.family,
      });
    }
  });

  it("3. PVP lấy yêu cầu: thấy phòng 501, 502 chưa đặt, đặt giúp phòng 502", async () => {
    const dep = fx.rooms.room501.departmentId;
    const w = await wardMeals(db, { departmentId: dep, date: DAY, now: T.rounds });
    const todo = Object.fromEntries(w.rooms.map((r) => [r.roomCode, roomTodo(r, w.slots)]));
    expect(todo).toEqual({ "501": { missing: 3, review: 0 }, "502": { missing: 3, review: 0 }, "503": { missing: 1, review: 0 } });
    const r = await pvpSaveRoom(db, {
      admissionId: fx.admissions.b.id, date: DAY,
      meals: [
        { meal: "SANG", version: null, patientDishId: fx.dishes.chao.id, tags: [], guests: [] },
        { meal: "TRUA", version: null, patientDishId: fx.dishes.com.id, tags: [], guests: [] },
      ],
      actor: { channel: "PVP", userId: 3 }, now: T.rounds,
    });
    expect(r).toEqual({ saved: ["SANG", "TRUA"], failed: [] });
  });

  it("4. bếp xem bảng trưa: tổng món, kiêng bò của 503, phòng 501 chưa đặt", async () => {
    const b = await kitchenBoard(db, { date: DAY, meal: "TRUA", now: T.rounds });
    expect(b).toMatchObject({ locked: false, roomsOrdered: 2, openAdmissions: 3, totalPatient: 2, totalGuest: 2 });
    expect(b.dishes).toMatchObject([{ name: "Cơm", patient: 2, guest: 2 }]);
    // Ghi chú theo phòng của bảng Tổng theo món: kiêng khem nằm cùng dòng món đã đặt.
    expect(b.dishes[0].rooms).toEqual([expect.objectContaining({ roomCode: "503", items: expect.arrayContaining(["Kiêng bò"]) })]);
    expect(b.notes).toMatchObject([{ roomCode: "503", tags: ["Kiêng bò"] }]);
    expect(b.unordered).toMatchObject([{ roomCode: "501" }]);
  });

  it("5. qua giờ chốt trưa: người nhà không sửa được, điều dưỡng sửa có lý do, bếp thấy thay đổi", async () => {
    const o = await db.mealOrder.findFirstOrThrow({ where: { admissionId: c.admissionId, meal: "TRUA" } });
    await expectCode(
      patientSaveOrder(db, { admissionId: c.admissionId, serviceDate: DAY, meal: "TRUA", expectedVersion: o.version, patientDishId: fx.dishes.com.id, tags: [], guests: [], now: T.afterLunchCutoff }),
      "CUTOFF_PASSED",
    );
    await saveOrder(db, {
      admissionId: c.admissionId, serviceDate: DAY, meal: "TRUA", expectedVersion: o.version,
      patient: { dishId: fx.dishes.com.id, tags: ["KIENG_BO"] }, guests: [{ dishId: fx.dishes.com.id, quantity: 3 }],
      override: { reason: "Người nhà đến thêm" }, actor: { channel: "NURSE", userId: 1 }, now: T.afterLunchCutoff,
    });
    const b = await kitchenBoard(db, { date: DAY, meal: "TRUA", now: T.afterLunchCutoff });
    expect(b.locked).toBe(true);
    expect(b.changed).toMatchObject([{ roomCode: "503", text: "Khách Cơm 2 → 3", reason: "Người nhà đến thêm" }]);
    const tickets = await kitchenTickets(db, { date: DAY, meal: "TRUA" });
    expect(tickets.find((t) => t.roomCode === "503")).toMatchObject({ guestTotal: 120000 });
  });

  it("6. bữa trưa: PVP giao suất trên xe, sau bữa thu khay, người nhà đánh giá", async () => {
    const dep = fx.rooms.room501.departmentId;
    const cart = await deliveryList(db, { departmentId: dep, date: DAY, meal: "TRUA", now: T.afterLunch });
    expect(cart.rows.map((r) => [r.roomCode, r.status])).toEqual([["502", null], ["503", null]]);
    for (const r of cart.rows) await markDelivery(db, { orderId: r.orderId, action: "DELIVER", actorId: 3, now: T.afterLunch });
    const list = await trayList(db, { departmentId: dep, date: DAY, meal: "TRUA", now: T.afterLunch });
    expect(list.rows.map((r) => r.roomCode)).toEqual(["502", "503"]);
    await saveTray(db, { orderId: list.rows[0].orderId, level: "ALL", actorId: 3, now: T.afterLunch });
    await saveTray(db, { orderId: list.rows[1].orderId, level: "HALF", reasons: ["NHAT"], actorId: 3, now: T.afterLunch });
    await rateMeal(db, { admissionId: c.admissionId, orderId: list.rows[1].orderId, stars: 3, tags: ["NHAT"], comment: "Cơm hơi nhạt", now: T.afterLunch });
  });

  it("7. bếp trưởng xem báo cáo tuần", async () => {
    const r = await weeklyReport(db, { monday: "2026-11-30", now: T.evening });
    // Đã phát: sáng 502, sáng 503, trưa 502, trưa 503.
    expect(r).toMatchObject({ served: 4, collected: 2, pctAll: 25, pctWaste: 25, pctMissing: 50 });
    expect(r.dishes).toEqual([{ name: "Cơm", served: 2, collected: 2, waste: 1, pctWaste: 50, reasons: [{ label: "Nhạt", count: 1 }] }]);
    expect(r.ratings).toMatchObject({ count: 1, average: 3, comments: [{ roomCode: "503", comment: "Cơm hơi nhạt" }] });
  });

  it("8. ra viện không tự hủy phiếu; người nhà nhắc thì hủy được bữa chưa chốt", async () => {
    await patientSaveOrder(db, {
      admissionId: c.admissionId, serviceDate: NEXT_DAY, meal: "TRUA", expectedVersion: null, patientDishId: fx.dishes.com.id, tags: [], guests: [], now: T.family,
    });
    const { openOrders } = await dischargeAdmission(db, { admissionId: c.admissionId, at: T.evening, actor: { channel: "NURSE", userId: 1 } });
    expect(openOrders.length).toBeGreaterThan(0);
    // Phiên người nhà hết hiệu lực khi ra viện.
    expect(await findPatientSession(db, { qrToken: "token-503", token, now: T.evening })).toBeNull();
    const up = await upcomingOrders(db, { admissionId: c.admissionId, now: T.evening });
    const open = up.filter((o) => !o.locked).map((o) => o.orderId);
    expect(open).toHaveLength(1);
    await patientCancel(db, { admissionId: c.admissionId, orderIds: open, now: T.evening });
    expect(await db.mealOrder.count({ where: { admissionId: c.admissionId, status: "CANCELLED" } })).toBe(1);
  });
});
