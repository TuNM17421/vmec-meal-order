import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { kitchenBoard, kitchenTickets, pvpSaveRoom, roomTodo, trayParts, wardMeals } from "@/server/rounds";
import { saveOrder } from "@/server/orders";
import { removeMenuItem } from "@/server/menu";
import { BEFORE_ALL_CUTOFFS, DAY, NEXT_DAY, db, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const now = BEFORE_ALL_CUTOFFS;
const pvp = { channel: "PVP" as const, userId: 3 };
/** 10:00 giờ VN ngày 1/12: sáng và trưa đã chốt, tối chưa. */
const tenAm = new Date("2026-12-01T03:00:00Z");

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("lấy yêu cầu (PVP)", () => {
  it("liệt kê phòng của khoa với 3 bữa, đếm bữa còn thiếu và phiếu cần chọn lại", async () => {
    const dep = fx.rooms.room501.departmentId;
    await saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "SANG", expectedVersion: null, patient: { dishId: fx.dishes.pho.id }, actor: { channel: "QR" }, now });
    await saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TOI", expectedVersion: null, patient: { dishId: fx.dishes.chao.id }, guests: [{ dishId: fx.dishes.com.id, quantity: 2 }], actor: { channel: "QR" }, now });
    // Bếp rút món phở khỏi bữa sáng: phiếu sáng của A cần chọn lại.
    await removeMenuItem(db, { serviceDate: DAY, meal: "SANG", dishId: fx.dishes.pho.id, now });
    const w = await wardMeals(db, { departmentId: dep, date: DAY, now });
    // Trưa: suất cơm; tối: suất cơm và cháo gọi thay suất cơm.
    expect(w.slots.map((s) => [s.meal, s.dishes.length, s.locked])).toEqual([["SANG", 1, false], ["TRUA", 1, false], ["TOI", 2, false]]);
    expect(w.slots[2].dishes[0]).toMatchObject({ name: "Cơm", kind: "MAM", components: ["Thịt kho", "Canh rau"] });
    expect(w.slots[2].guestPrice).toBe(40000);
    const a = w.rooms.find((r) => r.roomCode === "501")!;
    expect(a.admission!.meals[0]).toMatchObject({ needsReview: true, patient: { name: "Phở", onMenu: false } });
    expect(a.admission!.meals[2]).toMatchObject({ needsReview: false, patient: { name: "Cháo", onMenu: true }, guests: [{ name: "Cơm", quantity: 2 }] });
    expect(roomTodo(a, w.slots)).toEqual({ missing: 1, review: 1 });
    const b = w.rooms.find((r) => r.roomCode === "502")!;
    expect(roomTodo(b, w.slots)).toEqual({ missing: 3, review: 0 });
    // Đã chốt thì không còn tính là việc của PVP.
    const late = await wardMeals(db, { departmentId: dep, date: DAY, now: tenAm });
    expect(roomTodo(late.rooms.find((r) => r.roomCode === "502")!, late.slots)).toEqual({ missing: 1, review: 0 });
  });

  it("lưu từng bữa riêng: bữa đã chốt bị từ chối, các bữa khác vẫn lưu", async () => {
    const r = await pvpSaveRoom(db, {
      admissionId: fx.admissions.b.id,
      date: DAY,
      meals: [
        { meal: "SANG", version: null, patientDishId: fx.dishes.chao.id, tags: [], guests: [] },
        { meal: "TOI", version: null, patientDishId: fx.dishes.com.id, tags: ["KIENG_BO"], guests: [{ dishId: fx.dishes.chao.id, quantity: 1 }, { dishId: fx.dishes.com.id, quantity: 0 }] },
      ],
      actor: pvp,
      now: tenAm,
    });
    expect(r.saved).toEqual(["TOI"]);
    expect(r.failed).toMatchObject([{ meal: "SANG", code: "CUTOFF_PASSED" }]);
    const ev = await db.orderEvent.findFirstOrThrow({ where: { order: { admissionId: fx.admissions.b.id } } });
    expect(ev).toMatchObject({ channel: "PVP", actorId: 3 });
  });

  it("chọn lại món cho phiếu bị đánh dấu thì bỏ đánh dấu", async () => {
    const o = await saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: NEXT_DAY, meal: "TOI", expectedVersion: null, patient: { dishId: fx.dishes.chao.id }, actor: { channel: "QR" }, now });
    await removeMenuItem(db, { serviceDate: NEXT_DAY, meal: "TOI", dishId: fx.dishes.chao.id, now });
    const fresh = await db.mealOrder.findUniqueOrThrow({ where: { id: o.orderId } });
    const r = await pvpSaveRoom(db, { admissionId: fx.admissions.a.id, date: NEXT_DAY, meals: [{ meal: "TOI", version: fresh.version, patientDishId: fx.dishes.com.id, tags: [], guests: [] }], actor: pvp, now });
    expect(r.saved).toEqual(["TOI"]);
    expect((await db.mealOrder.findUniqueOrThrow({ where: { id: o.orderId } })).needsReview).toBe(false);
  });
});

describe("bảng điều phối của bếp", () => {
  it("tổng theo món, theo chế độ ăn, lưu ý kiêng, phòng chưa đặt và phiếu đổi sau giờ chốt", async () => {
    await db.restrictionTag.create({ data: { code: "AN_NHAT", label: "Ăn nhạt" } });
    const o = await saveOrder(db, {
      admissionId: fx.admissions.a.id,
      serviceDate: DAY,
      meal: "TRUA",
      expectedVersion: null,
      patient: { dishId: fx.dishes.com.id, tags: ["KIENG_BO"], note: "Cắt nhỏ" },
      guests: [{ dishId: fx.dishes.com.id, quantity: 1 }],
      actor: { channel: "QR" },
      now,
    });
    let b = await kitchenBoard(db, { date: DAY, meal: "TRUA", now });
    expect(b).toMatchObject({ locked: false, roomsOrdered: 1, openAdmissions: 2, totalPatient: 1, totalGuest: 1 });
    expect(b.dishes).toEqual([
      {
        name: "Cơm",
        patient: 1,
        guest: 1,
        category: "Suất cơm",
        tray: true,
        diets: [{ code: "BT", name: "Bình thường", count: 1 }],
        // Ghi chú theo phòng cho bảng Tổng theo món: kiêng khem rồi ghi chú riêng của phiếu.
        rooms: [{ roomCode: "501", items: ["Kiêng bò", "Cắt nhỏ"] }],
        parts: [{ name: "Thịt kho", count: 2 }, { name: "Canh rau", count: 2 }],
      },
    ]);
    expect(b.diets).toEqual([{ code: "BT", name: "Bình thường", count: 1 }]);
    expect(b.notes).toEqual([{ roomCode: "501", dish: "Cơm", tags: ["Kiêng bò"], note: "Cắt nhỏ" }]);

    // Kiêng khem ghi trên hồ sơ người bệnh cũng lên bảng, gộp với thẻ của phiếu và không lặp.
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { restrictions: ["AN_NHAT", "KIENG_BO"] } });
    b = await kitchenBoard(db, { date: DAY, meal: "TRUA", now });
    expect(b.notes).toEqual([{ roomCode: "501", dish: "Cơm", tags: ["Ăn nhạt", "Kiêng bò"], note: "Cắt nhỏ" }]);
    expect(b.unordered).toEqual([{ roomCode: "502", department: "thử" }]);
    expect(b.changed).toEqual([]);

    // Điều dưỡng sửa sau giờ chốt: bếp thấy trong "Đổi sau giờ chốt".
    await saveOrder(db, {
      admissionId: fx.admissions.a.id,
      serviceDate: DAY,
      meal: "TRUA",
      expectedVersion: o.version,
      patient: { dishId: fx.dishes.com.id, tags: ["KIENG_BO"] },
      guests: [{ dishId: fx.dishes.com.id, quantity: 2 }],
      override: { reason: "Người nhà đến thêm" },
      actor: { channel: "NURSE", userId: 1 },
      now: tenAm,
    });
    b = await kitchenBoard(db, { date: DAY, meal: "TRUA", now: tenAm });
    expect(b.locked).toBe(true);
    expect(b.changed).toMatchObject([{ roomCode: "501", text: "Khách Cơm 1 → 2", reason: "Người nhà đến thêm", channel: "NURSE" }]);

    const t = await kitchenTickets(db, { date: DAY, meal: "TRUA" });
    expect(t).toMatchObject([{ roomCode: "501", label: "Bệnh nhân A", patient: { name: "Cơm", choices: [], restrictions: ["Ăn nhạt", "Kiêng bò"] }, guests: [{ name: "Cơm", quantity: 2, price: 40000, total: 80000 }], guestTotal: 80000 }]);
  });
  it("suất bệnh nhân của từng món chia theo chế độ ăn (suất khách không tính)", async () => {
    await db.dietCode.create({ data: { code: "GM", name: "Giảm muối" } });
    await db.admission.update({ where: { id: fx.admissions.b.id }, data: { dietCode: "GM" } });
    for (const a of [fx.admissions.a, fx.admissions.b]) {
      await saveOrder(db, {
        admissionId: a.id,
        serviceDate: DAY,
        meal: "TRUA",
        expectedVersion: null,
        patient: { dishId: fx.dishes.com.id },
        guests: a === fx.admissions.a ? [{ dishId: fx.dishes.com.id, quantity: 1 }] : [],
        actor: { channel: "QR" },
        now,
      });
    }
    const b = await kitchenBoard(db, { date: DAY, meal: "TRUA", now });
    expect(b.dishes[0]).toMatchObject({ name: "Cơm", patient: 2, guest: 1, diets: [{ code: "BT", count: 1 }, { code: "GM", name: "Giảm muối", count: 1 }] });
  });
});

describe("thành phần suất cơm trên bảng điều phối", () => {
  it("tách cơm trắng và gạo lứt, hoa quả và sữa chua theo lựa chọn của bệnh nhân", () => {
    const parts = trayParts(["Cơm trắng", "Cá kho", "Canh bí", "Hoa quả"], 10, new Map([["GAO_LUT", 3], ["SUA_CHUA", 10]]));
    expect(parts).toEqual([
      { name: "Cá kho", count: 10 },
      { name: "Canh bí", count: 10 },
      { name: "Cơm trắng", count: 7 },
      { name: "Gạo lứt", count: 3 },
      { name: "Sữa chua", count: 10 },
    ]);
  });
  it("không có cơm hay hoa quả trong suất cơm và không ai chọn thì không thêm dòng", () => {
    expect(trayParts(["Thịt kho"], 2, new Map())).toEqual([{ name: "Thịt kho", count: 2 }]);
  });
});
