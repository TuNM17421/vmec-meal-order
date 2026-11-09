import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  cancelUpcomingOrders,
  changeDiet,
  dischargeAdmission,
  kitchenSummary,
  roomsWithoutOrder,
  saveOrder,
  verifyRoomAccess,
} from "@/server/orders";
import { OrderError } from "@/server/errors";
import { BEFORE_ALL_CUTOFFS, DAY, NEXT_DAY, db, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const qr = { channel: "QR" as const };
const now = BEFORE_ALL_CUTOFFS;

async function expectCode(p: Promise<unknown>, code: string) {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(OrderError);
  expect((err as OrderError).code).toBe(code);
  return err as OrderError;
}

beforeEach(async () => {
  fx = await seedFixture();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("một phiếu cho mỗi phòng, mỗi ngày, mỗi bữa", () => {
  it("lần đặt thứ hai cho cùng bữa không tạo phiếu mới", async () => {
    const base = { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "SANG" as const, actor: qr, now };
    await saveOrder(db, { ...base, expectedVersion: null, patient: { dishId: fx.dishes.chao.id } });
    await expectCode(saveOrder(db, { ...base, expectedVersion: null, patient: { dishId: fx.dishes.pho.id } }), "VERSION_CONFLICT");
    expect(await db.mealOrder.count()).toBe(1);
  });

  it("hai người cùng tạo phiếu đầu tiên một lúc: chỉ một phiếu được tạo", async () => {
    const base = { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA" as const, expectedVersion: null, now };
    const results = await Promise.allSettled([
      saveOrder(db, { ...base, actor: qr, patient: { dishId: fx.dishes.com.id } }),
      saveOrder(db, { ...base, actor: { channel: "PVP" }, patient: { dishId: fx.dishes.com.id } }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.mealOrder.count()).toBe(1);
  });

  it("cơ sở dữ liệu chặn dòng suất bệnh nhân thứ hai trong một phiếu", async () => {
    const order = await saveOrder(db, {
      admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "SANG", expectedVersion: null,
      patient: { dishId: fx.dishes.chao.id }, actor: qr, now,
    });
    await expect(
      db.orderLine.create({ data: { orderId: order.orderId, kind: "PATIENT", dishId: fx.dishes.pho.id, quantity: 1 } }),
    ).rejects.toThrow();
  });
});

describe("ví dụ đổi món và đổi số suất trong tài liệu phân tích", () => {
  it("sáng cháo sang phở, trưa thêm 2 rồi bớt còn 1 suất khách: tổng của bếp đúng", async () => {
    const a = fx.admissions.a.id;
    const sang = await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "SANG", expectedVersion: null, patient: { dishId: fx.dishes.chao.id }, actor: qr, now });
    let trua = await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, actor: qr, now });
    await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TOI", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, actor: qr, now });

    const sang2 = await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "SANG", expectedVersion: sang.version, patient: { dishId: fx.dishes.pho.id }, actor: qr, now });
    expect(sang2.orderId).toBe(sang.orderId);
    expect(sang2.version).toBe(2);

    trua = await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TRUA", expectedVersion: trua.version, patient: { dishId: fx.dishes.com.id }, guests: [{ dishId: fx.dishes.com.id, quantity: 2 }], actor: qr, now });
    trua = await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TRUA", expectedVersion: trua.version, patient: { dishId: fx.dishes.com.id }, guests: [{ dishId: fx.dishes.com.id, quantity: 1 }], actor: qr, now });

    expect(await db.mealOrder.count()).toBe(3);

    const s = await kitchenSummary(db, { serviceDate: DAY, meal: "SANG" });
    expect(s.dishes).toEqual([{ dishId: fx.dishes.pho.id, dishName: "Phở", patient: 1, guest: 0 }]);
    const t = await kitchenSummary(db, { serviceDate: DAY, meal: "TRUA" });
    expect(t.totalPatient).toBe(1);
    expect(t.totalGuest).toBe(1);

    const events = await db.orderEvent.findMany({ where: { orderId: trua.orderId }, orderBy: { id: "asc" } });
    expect(events.map((e) => e.action)).toEqual(["CREATE", "UPDATE", "UPDATE"]);
  });
});

describe("khóa lạc quan", () => {
  it("người lưu sau bị từ chối và nhận bản mới nhất", async () => {
    const a = fx.admissions.a.id;
    const v1 = await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "SANG", expectedVersion: null, patient: { dishId: fx.dishes.chao.id }, actor: qr, now });
    await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "SANG", expectedVersion: v1.version, patient: { dishId: fx.dishes.pho.id }, actor: qr, now });
    const err = await expectCode(
      saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "SANG", expectedVersion: v1.version, patient: { dishId: fx.dishes.chao.id }, actor: { channel: "PVP" }, now }),
      "VERSION_CONFLICT",
    );
    expect((err.details as { current: { version: number } }).current.version).toBe(2);
  });
});

describe("giờ chốt", () => {
  const afterLunchCutoff = new Date("2026-12-01T02:30:00Z"); // 9:30 giờ VN

  it("sửa sau giờ chốt bị từ chối", async () => {
    await expectCode(
      saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, actor: qr, now: afterLunchCutoff }),
      "CUTOFF_PASSED",
    );
  });

  it("chỉ điều dưỡng hoặc bếp được sửa sau giờ chốt, có ghi lý do", async () => {
    const base = { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA" as const, expectedVersion: null, patient: { dishId: fx.dishes.com.id }, now: afterLunchCutoff, override: { reason: "Bệnh nhân mới chuyển khoa" } };
    await expectCode(saveOrder(db, { ...base, actor: { channel: "PVP" } }), "OVERRIDE_NOT_ALLOWED");
    const saved = await saveOrder(db, { ...base, actor: { channel: "NURSE", userId: 3 } });
    const ev = await db.orderEvent.findFirstOrThrow({ where: { orderId: saved.orderId } });
    expect(ev.reason).toBe("Bệnh nhân mới chuyển khoa");
  });
});

describe("ra viện và hủy phiếu", () => {
  async function orderFour(a: number) {
    const ids: Record<string, number> = {};
    for (const [day, meal, dish] of [
      [DAY, "SANG", fx.dishes.chao.id],
      [DAY, "TRUA", fx.dishes.com.id],
      [DAY, "TOI", fx.dishes.com.id],
      [NEXT_DAY, "SANG", fx.dishes.pho.id],
    ] as const) {
      const o = await saveOrder(db, { admissionId: a, serviceDate: day, meal, expectedVersion: null, patient: { dishId: dish }, actor: qr, now });
      ids[`${day}-${meal}`] = o.orderId;
    }
    return ids;
  }
  // 10:00 giờ VN ngày 1/12: sáng và trưa đã chốt, tối chưa.
  const at = new Date("2026-12-01T03:00:00Z");

  it("ra viện không tự hủy phiếu nào: không nhắc hủy thì vẫn nấu và tính tiền", async () => {
    const a = fx.admissions.a.id;
    const ids = await orderFour(a);
    const res = await dischargeAdmission(db, { admissionId: a, at, actor: { channel: "NURSE" } });
    expect(res.openOrders.sort()).toEqual(Object.values(ids).sort());
    expect((await kitchenSummary(db, { serviceDate: DAY, meal: "TOI" })).totalPatient).toBe(1);
    await expectCode(
      saveOrder(db, { admissionId: a, serviceDate: NEXT_DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, actor: qr, now }),
      "ADMISSION_CLOSED",
    );
  });

  it("người bệnh nhắc hủy: hủy bữa chưa chốt, giữ bữa đã chốt, ghi lý do; làm được cả sau khi ra viện", async () => {
    const a = fx.admissions.a.id;
    const ids = await orderFour(a);
    await dischargeAdmission(db, { admissionId: a, at, actor: { channel: "NURSE" } });
    await expectCode(cancelUpcomingOrders(db, { admissionId: a, reason: " ", now: at, actor: { channel: "NURSE" } }), "CANCEL_REASON_REQUIRED");
    const res = await cancelUpcomingOrders(db, { admissionId: a, reason: "Người nhà báo hủy khi ra viện", now: at, actor: { channel: "NURSE", userId: 7 } });
    expect(res.kept.sort()).toEqual([ids[`${DAY}-SANG`], ids[`${DAY}-TRUA`]].sort());
    expect(res.cancelled.sort()).toEqual([ids[`${DAY}-TOI`], ids[`${NEXT_DAY}-SANG`]].sort());
    expect((await kitchenSummary(db, { serviceDate: DAY, meal: "TOI" })).totalPatient).toBe(0);
    const ev = await db.orderEvent.findFirstOrThrow({ where: { orderId: ids[`${DAY}-TOI`], action: "CANCEL_ON_REQUEST" } });
    expect(ev).toMatchObject({ reason: "Người nhà báo hủy khi ra viện", actorId: 7, channel: "NURSE" });
    // Bấm lần nữa không hủy thêm gì.
    expect((await cancelUpcomingOrders(db, { admissionId: a, reason: "lần hai", now: at, actor: { channel: "NURSE" } })).cancelled).toEqual([]);
  });
});

describe("đổi chế độ ăn", () => {
  it("gắn cờ phiếu chưa chốt để chọn lại; lưu lại thì gỡ cờ", async () => {
    const a = fx.admissions.a.id;
    const o = await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TOI", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, actor: qr, now });
    await db.dietCode.create({ data: { code: "LONG", name: "Ăn lỏng" } });
    const { flagged } = await changeDiet(db, { admissionId: a, dietCode: "LONG", now, actor: { channel: "NURSE" } });
    expect(flagged).toEqual([o.orderId]);
    await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TOI", expectedVersion: o.version, patient: { dishId: fx.dishes.chao.id }, actor: { channel: "PVP" }, now });
    expect((await db.mealOrder.findUniqueOrThrow({ where: { id: o.orderId } })).needsReview).toBe(false);
  });
});

describe("phòng chưa đặt", () => {
  it("chỉ liệt kê bệnh nhân đang nằm viện chưa có phiếu", async () => {
    await saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, actor: qr, now });
    const list = await roomsWithoutOrder(db, { serviceDate: DAY, meal: "TRUA" });
    expect(list.map((r) => r.roomCode)).toEqual(["502"]);
    await dischargeAdmission(db, { admissionId: fx.admissions.b.id, at: now, actor: { channel: "NURSE" } });
    expect(await roomsWithoutOrder(db, { serviceDate: DAY, meal: "TRUA" })).toEqual([]);
  });
});

describe("suất khách và thực đơn", () => {
  it("trên 10 suất khách phải xác nhận lại", async () => {
    const base = { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA" as const, expectedVersion: null, patient: { dishId: fx.dishes.com.id }, guests: [{ dishId: fx.dishes.com.id, quantity: 11 }], actor: qr, now };
    await expectCode(saveOrder(db, base), "NEEDS_CONFIRMATION");
    const ok = await saveOrder(db, { ...base, confirmLargeGuestCount: true });
    expect(ok.lines.find((l) => l.kind === "GUEST")?.quantity).toBe(11);
  });

  it("món không có trong thực đơn bữa đó bị từ chối", async () => {
    await expectCode(
      saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "SANG", expectedVersion: null, patient: { dishId: fx.dishes.banhmi.id }, actor: qr, now }),
      "DISH_NOT_ON_MENU",
    );
  });

  it("tag kiêng khem lạ bị từ chối, tag đúng được lưu", async () => {
    const base = { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "SANG" as const, expectedVersion: null, actor: qr, now };
    await expectCode(saveOrder(db, { ...base, patient: { dishId: fx.dishes.pho.id, tags: ["KHONG_CO"] } }), "INVALID_TAG");
    const ok = await saveOrder(db, { ...base, patient: { dishId: fx.dishes.pho.id, tags: ["KIENG_BO"] } });
    expect(ok.lines[0].tags).toEqual(["KIENG_BO"]);
  });
});

describe("xác thực QR", () => {
  it("sai 5 lần thì khóa 15 phút", async () => {
    for (let i = 1; i <= 4; i++) {
      const err = await expectCode(verifyRoomAccess(db, { qrToken: "token-501", code: "0000", now }), "WRONG_CODE");
      expect((err.details as { remaining: number }).remaining).toBe(5 - i);
    }
    await expectCode(verifyRoomAccess(db, { qrToken: "token-501", code: "0000", now }), "LOCKED");
    await expectCode(verifyRoomAccess(db, { qrToken: "token-501", code: "1234", now }), "LOCKED");
    const later = new Date(now.getTime() + 16 * 60 * 1000);
    const ok = await verifyRoomAccess(db, { qrToken: "token-501", code: "1234", now: later });
    expect(ok).toMatchObject({ roomCode: "501", label: "Bệnh nhân A" });
  });

  it("phòng không có bệnh nhân thì báo rõ", async () => {
    await dischargeAdmission(db, { admissionId: fx.admissions.a.id, at: now, actor: { channel: "NURSE" } });
    await expectCode(verifyRoomAccess(db, { qrToken: "token-501", code: "1234", now }), "NO_OPEN_ADMISSION");
  });
});

describe("lịch sử phiếu", () => {
  it("không sửa được bản ghi lịch sử", async () => {
    const o = await saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "SANG", expectedVersion: null, patient: { dishId: fx.dishes.chao.id }, actor: qr, now });
    const ev = await db.orderEvent.findFirstOrThrow({ where: { orderId: o.orderId } });
    await expect(db.orderEvent.update({ where: { id: ev.id }, data: { reason: "sửa" } })).rejects.toThrow();
  });
});
