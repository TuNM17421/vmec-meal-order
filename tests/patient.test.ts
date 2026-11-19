import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  copyFromToday,
  findPatientSession,
  openPatientSession,
  patientCancel,
  patientDay,
  patientSaveOrder,
  patientUndoCancel,
  roomGate,
} from "@/server/patient";
import { resetVerifyCode } from "@/server/admissions";
import { dischargeAdmission, saveOrder } from "@/server/orders";
import { OrderError } from "@/server/errors";
import { BEFORE_ALL_CUTOFFS, DAY, NEXT_DAY, SIG, db, expectCode, seedFixture } from "./helpers";
import { pvpSaveRoom } from "@/server/rounds";
import { listActivity } from "@/server/activity";
import { purgeOldSignatures } from "@/server/signature";
import { vnToday } from "@/server/time";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const now = BEFORE_ALL_CUTOFFS;
/** 07:30 giờ VN ngày 1/12: sáng 1/12 đã chốt, trưa và tối còn mở, cả ngày 2/12 còn mở. */
const morning = new Date("2026-12-01T00:30:00Z");

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("vào trang QR", () => {
  it("báo đúng trạng thái phòng: QR sai, phòng trống, đang khóa, nhập mã", async () => {
    expect((await roomGate(db, { qrToken: "khong-co", now })).kind).toBe("invalid");
    expect((await roomGate(db, { qrToken: "token-501", now })).kind).toBe("code");
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { lockedUntil: new Date(now.getTime() + 60_000) } });
    expect((await roomGate(db, { qrToken: "token-501", now })).kind).toBe("locked");
    await dischargeAdmission(db, { admissionId: fx.admissions.a.id, at: now, actor: { channel: "NURSE" } });
    expect((await roomGate(db, { qrToken: "token-501", now })).kind).toBe("empty");
  });

  it("sai mã thì đếm lùi số lần còn lại; đúng mã thì mở phiên cho đúng phòng", async () => {
    const err = await expectCode(openPatientSession(db, { qrToken: "token-501", code: "0000", now }), "WRONG_CODE");
    expect((err as OrderError).details).toEqual({ remaining: 4 });
    await expectCode(openPatientSession(db, { qrToken: "token-501", code: "12a4", now }), "WRONG_CODE");
    const s = await openPatientSession(db, { qrToken: "token-501", code: "1234", now });
    const p = await findPatientSession(db, { qrToken: "token-501", token: s.token, now });
    expect(p).toMatchObject({ admissionId: fx.admissions.a.id, label: "Bệnh nhân A", roomCode: "501" });
    // Cookie của phòng 501 không mở được phòng 502.
    expect(await findPatientSession(db, { qrToken: "token-502", token: s.token, now })).toBeNull();
    // Chỉ lưu bản băm của token.
    expect(await db.patientSession.count({ where: { tokenHash: s.token } })).toBe(0);
  });

  it("phiên hết hiệu lực khi cấp mã mới, khi ra viện hoặc quá hạn", async () => {
    const at = new Date(Date.now() - 60_000);
    await db.admission.updateMany({ data: { codeIssuedAt: new Date(Date.now() - 3600_000) } });
    const s = await openPatientSession(db, { qrToken: "token-501", code: "1234", now: at });
    expect(await findPatientSession(db, { qrToken: "token-501", token: s.token })).not.toBeNull();
    expect(await findPatientSession(db, { qrToken: "token-501", token: s.token, now: new Date(s.expiresAt.getTime() + 1) })).toBeNull();
    await resetVerifyCode(db, { admissionId: fx.admissions.a.id });
    expect(await findPatientSession(db, { qrToken: "token-501", token: s.token })).toBeNull();

    const s2 = await openPatientSession(db, { qrToken: "token-502", code: "5678", now: at });
    await dischargeAdmission(db, { admissionId: fx.admissions.b.id, actor: { channel: "NURSE" } });
    expect(await findPatientSession(db, { qrToken: "token-502", token: s2.token })).toBeNull();
  });
});

describe("người nhà đặt món", () => {
  it("không cho chọn món không hợp chế độ ăn cho suất bệnh nhân, suất khách thì được", async () => {
    await db.dish.update({ where: { id: fx.dishes.pho.id }, data: { diets: ["GM"] } });
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { restrictions: ["KIENG_BO"] } });
    const day = await patientDay(db, { admissionId: fx.admissions.a.id, dietCode: "BT", date: DAY, now });
    expect(day.find((m) => m.meal === "SANG")!.dishes.find((d) => d.dishId === fx.dishes.pho.id)!.unfit).toBe(true);
    await expectCode(
      patientSaveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "SANG", expectedVersion: null, patientDishId: fx.dishes.pho.id, tags: [], guests: [], now }),
      "DISH_NOT_ON_MENU",
    );
    const o = await patientSaveOrder(db, {
      admissionId: fx.admissions.a.id,
      serviceDate: DAY,
      meal: "SANG",
      expectedVersion: null,
      patientDishId: fx.dishes.chao.id,
      tags: ["KIENG_BO"],
      guests: [{ dishId: fx.dishes.pho.id, quantity: 2 }, { dishId: fx.dishes.chao.id, quantity: 0 }],
      signature: SIG,
      now,
    });
    expect(o.lines).toHaveLength(2);
    const ev = await db.orderEvent.findFirstOrThrow({ where: { orderId: o.orderId } });
    expect(ev.channel).toBe("QR");
  });

  it("người nhà chỉ tự thêm mục kiêng y tế, tôn giáo; mục điều dưỡng đã ghi thì giữ (BN-03)", async () => {
    await db.restrictionTag.create({ data: { code: "DI_UNG", label: "Dị ứng", patientSelectable: true } });
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { restrictions: ["KIENG_BO"] } });
    const base = { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA" as const, expectedVersion: null, patientDishId: fx.dishes.com.id, guests: [], now };
    // Kiêng bò không phải mục người nhà chọn được, nhưng điều dưỡng đã ghi nên vẫn lưu được.
    const o = await patientSaveOrder(db, { ...base, tags: ["KIENG_BO", "DI_UNG"], note: "Dị ứng đậu phộng" });
    expect((await db.orderLine.findFirstOrThrow({ where: { orderId: o.orderId, kind: "PATIENT" } })).tags.sort()).toEqual(["DI_UNG", "KIENG_BO"]);
    await db.admission.update({ where: { id: fx.admissions.b.id }, data: { restrictions: [] } });
    await expectCode(patientSaveOrder(db, { ...base, admissionId: fx.admissions.b.id, tags: ["KIENG_BO"] }), "INVALID_TAG");
  });

  it("PVP vừa sửa thì lần lưu của người nhà bị từ chối để xem lại (BN05)", async () => {
    const first = await patientSaveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TOI", expectedVersion: null, patientDishId: fx.dishes.com.id, tags: [], guests: [], now });
    await saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TOI", expectedVersion: first.version, patient: { dishId: fx.dishes.chao.id }, actor: { channel: "PVP" }, now });
    await expectCode(
      patientSaveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TOI", expectedVersion: first.version, patientDishId: fx.dishes.com.id, tags: [], guests: [], now }),
      "VERSION_CONFLICT",
    );
  });

  it("đặt giống hôm nay: chép món suất bệnh nhân của bữa chưa đặt, bỏ qua bữa đã đặt và suất khách", async () => {
    const a = fx.admissions.a.id;
    await db.admission.update({ where: { id: a }, data: { restrictions: ["KIENG_BO"] } });
    await patientSaveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patientDishId: fx.dishes.com.id, tags: ["KIENG_BO"], guests: [{ dishId: fx.dishes.com.id, quantity: 1 }], signature: SIG, now: morning });
    await patientSaveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TOI", expectedVersion: null, patientDishId: fx.dishes.chao.id, tags: [], guests: [], now: morning });
    await patientSaveOrder(db, { admissionId: a, serviceDate: NEXT_DAY, meal: "TOI", expectedVersion: null, patientDishId: fx.dishes.com.id, tags: [], guests: [], now: morning });
    const r = await copyFromToday(db, { admissionId: a, dietCode: "BT", date: NEXT_DAY, now: morning });
    expect(r).toEqual({ copied: ["TRUA"], skipped: [] });
    const next = await patientDay(db, { admissionId: a, dietCode: "BT", date: NEXT_DAY, now: morning });
    const lunch = next.find((m) => m.meal === "TRUA")!.order!;
    expect(lunch.patient).toMatchObject({ dishId: fx.dishes.com.id, tags: ["KIENG_BO"] });
    expect(lunch.guests).toEqual([]);
    expect(next.find((m) => m.meal === "TOI")!.order!.patient!.dishId).toBe(fx.dishes.com.id);
  });

  it("nút trong thẻ bữa chỉ chép đúng bữa đó", async () => {
    const a = fx.admissions.a.id;
    await patientSaveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patientDishId: fx.dishes.com.id, tags: [], guests: [], now: morning });
    await patientSaveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TOI", expectedVersion: null, patientDishId: fx.dishes.chao.id, tags: [], guests: [], now: morning });
    expect(await copyFromToday(db, { admissionId: a, dietCode: "BT", date: NEXT_DAY, meals: ["TOI"], now: morning })).toEqual({ copied: ["TOI"], skipped: [] });
    const next = await patientDay(db, { admissionId: a, dietCode: "BT", date: NEXT_DAY, now: morning });
    expect(next.find((m) => m.meal === "TRUA")!.order).toBeNull();
  });
});

describe("ký xác nhận suất khách (BN-03c)", () => {
  it("người nhà thêm hoặc đổi suất khách thì phải ký; không đổi thì không ký lại; PVP không cần ký", async () => {
    const a = fx.admissions.a.id;
    const guests = [{ dishId: fx.dishes.com.id, quantity: 2 }];
    const base = { admissionId: a, serviceDate: DAY, meal: "TRUA" as const, patientDishId: fx.dishes.com.id, tags: [], now };
    // Không có suất khách: không ký.
    const o1 = await patientSaveOrder(db, { ...base, expectedVersion: null, guests: [] });
    await expectCode(patientSaveOrder(db, { ...base, expectedVersion: o1.version, guests }), "SIGNATURE_REQUIRED");
    await expectCode(patientSaveOrder(db, { ...base, expectedVersion: o1.version, guests, signature: { signer: "FAMILY", path: "M1,1" } }), "SIGNATURE_REQUIRED");
    await expectCode(patientSaveOrder(db, { ...base, expectedVersion: o1.version, guests, signature: { signer: "FAMILY", path: '<script>alert(1)</script>' } }), "SIGNATURE_REQUIRED");
    const o2 = await patientSaveOrder(db, { ...base, expectedVersion: o1.version, guests, signature: { ...SIG, signer: "PATIENT" } });
    const ev = await db.orderEvent.findFirstOrThrow({ where: { orderId: o2.orderId }, orderBy: { id: "desc" } });
    expect(ev).toMatchObject({ signer: "PATIENT", signature: SIG.path, channel: "QR" });
    // Lưu lại, suất khách giữ nguyên: không ký lại. Đổi số suất: ký lại.
    const o3 = await patientSaveOrder(db, { ...base, expectedVersion: o2.version, note: "Ít cơm", guests });
    await expectCode(patientSaveOrder(db, { ...base, expectedVersion: o3.version, guests: [{ dishId: fx.dishes.com.id, quantity: 3 }] }), "SIGNATURE_REQUIRED");
    // PVP đặt giúp suất khách: không ký.
    const r = await pvpSaveRoom(db, {
      admissionId: fx.admissions.b.id,
      date: DAY,
      meals: [{ meal: "TRUA", version: null, patientDishId: fx.dishes.com.id, tags: [], guests: [{ dishId: fx.dishes.com.id, quantity: 1 }] }],
      actor: { channel: "PVP", userId: 1 },
      now,
    });
    expect(r.saved).toEqual(["TRUA"]);

    // Nhật ký: quản trị thấy ai ký và nét ký; quá 90 ngày thì xóa nét ký, giữ dòng.
    const log = await listActivity(db, { from: vnToday(), to: vnToday(), category: "ORDER" });
    expect(log.rows.find((x) => x.signature)?.signature).toEqual({ signer: "Người bệnh", path: SIG.path });
    expect(await purgeOldSignatures(db, new Date(Date.now() + 91 * 86_400_000))).toBe(1);
    expect(await db.orderEvent.count({ where: { signer: "PATIENT", signature: null } })).toBe(1);
    // Ngoài việc xóa nét ký, lịch sử phiếu vẫn không sửa được.
    await expect(db.orderEvent.updateMany({ where: { signer: "PATIENT" }, data: { signer: "FAMILY" } })).rejects.toThrow(/append-only/);
  });
});

describe("người bệnh tự hủy bữa (BN06)", () => {
  it("hủy bữa chưa chốt, giữ bữa đã chốt; hoàn tác mở lại đúng phiếu đó với các món cũ", async () => {
    const a = fx.admissions.a.id;
    const sang = await patientSaveOrder(db, { admissionId: a, serviceDate: DAY, meal: "SANG", expectedVersion: null, patientDishId: fx.dishes.chao.id, tags: [], guests: [], now });
    const toi = await patientSaveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TOI", expectedVersion: null, patientDishId: fx.dishes.com.id, tags: [], guests: [{ dishId: fx.dishes.chao.id, quantity: 2 }], signature: SIG, now });
    await expectCode(patientCancel(db, { admissionId: a, orderIds: [], now: morning }), "CANCEL_REASON_REQUIRED");
    const r = await patientCancel(db, { admissionId: a, orderIds: [sang.orderId, toi.orderId], now: morning });
    expect(r).toEqual({ cancelled: [toi.orderId], kept: [sang.orderId] });
    const ev = await db.orderEvent.findFirstOrThrow({ where: { orderId: toi.orderId, action: "CANCEL_ON_REQUEST" } });
    expect(ev).toMatchObject({ channel: "QR", reason: "Người bệnh tự hủy qua QR" });

    await patientUndoCancel(db, { admissionId: a, orderId: toi.orderId, now: morning });
    const back = await db.mealOrder.findUniqueOrThrow({ where: { id: toi.orderId }, include: { lines: true } });
    expect(back.status).toBe("OPEN");
    expect(back.lines.map((l) => [l.kind, l.dishId, l.quantity]).sort()).toEqual(
      [["GUEST", fx.dishes.chao.id, 2], ["PATIENT", fx.dishes.com.id, 1]].sort(),
    );
    expect(await db.orderEvent.count({ where: { orderId: toi.orderId, action: "REOPEN" } })).toBe(1);
  });

  it("không hủy được phiếu của phòng khác", async () => {
    const o = await patientSaveOrder(db, { admissionId: fx.admissions.b.id, serviceDate: DAY, meal: "TOI", expectedVersion: null, patientDishId: fx.dishes.com.id, tags: [], guests: [], now });
    const r = await patientCancel(db, { admissionId: fx.admissions.a.id, orderIds: [o.orderId], now });
    expect(r.cancelled).toEqual([]);
    await expectCode(patientUndoCancel(db, { admissionId: fx.admissions.a.id, orderId: o.orderId, now }), "ADMISSION_NOT_FOUND");
  });
});
