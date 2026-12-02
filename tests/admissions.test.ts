import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { admitPatient, ageOn, checkPatientInfo, correctPatient, grantPatientEdit, isPidCode, pidVerifyCode, resetVerifyCode, searchPatients, setPlannedDischarge, setRestrictions, transferRoom, unlockVerifyCode, wardRooms } from "@/server/admissions";
import { cancelUpcomingOrders, changeDiet, dischargeAdmission, saveOrder, upcomingOrders, verifyRoomAccess } from "@/server/orders";
import { BEFORE_ALL_CUTOFFS, DAY, NEXT_DAY, P, db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const nurse = { channel: "NURSE" as const };

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("nhập viện", () => {
  it("chỉ nhận nhãn mock, chặn tên thật", async () => {
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { dischargedAt: new Date() } });
    for (const label of ["Nguyễn Văn A", "Bệnh nhân a", "Bệnh nhân A1", "Bệnh nhân ABCD", "BN A"]) {
      await expectCode(admitPatient(db, { roomId: fx.rooms.room501.id, label, ...P(), dietCode: "BT" }), "INVALID_LABEL");
    }
    const r = await admitPatient(db, { roomId: fx.rooms.room501.id, label: "  Bệnh nhân   C ", ...P(), dietCode: "BT" });
    expect(r.verifyCode).toBe("0001");
    const a = await db.admission.findUniqueOrThrow({ where: { id: r.admissionId } });
    expect(a.label).toBe("Bệnh nhân C");
    expect(a.pid).toBe("100000001");
    expect(a.fullName).toBe("Nguyễn Văn Thử");
    expect(a.gender).toBe("NAM");
    expect(a.birthDate).toBe("1980-05-20");
  });

  it("PID đúng 9 chữ số; họ tên, giới tính, ngày sinh phải hợp lệ", () => {
    const base = { label: "Bệnh nhân C", pid: " 240 012 345 ", fullName: "  Trần   Thị Mẫu ", gender: "NU", birthDate: "1990-02-28" };
    expect(checkPatientInfo(base, "2026-11-15").pid).toBe("240012345");
    expect(checkPatientInfo(base, "2026-11-15").fullName).toBe("Trần Thị Mẫu");
    expect(checkPatientInfo({ ...base, fullName: "H'Hen Niê" }, "2026-11-15").fullName).toBe("H'Hen Niê");
    const bad = (x: Partial<typeof base>) => () => checkPatientInfo({ ...base, ...x }, "2026-11-15");
    for (const pid of ["12345678", "1234567890", "24001234A", "AB0012345", ""]) expect(bad({ pid })).toThrow(/PID/);
    for (const fullName of ["", "   ", "A", "Nguyễn Văn 3", "<b>Lan</b>", "x".repeat(81)]) expect(bad({ fullName })).toThrow(/họ tên|Họ tên/);
    expect(bad({ gender: "" })).toThrow(/giới tính/);
    for (const birthDate of ["1990-02-30", "2026-11-16", "1900-01-01", "28/02/1990", ""]) expect(bad({ birthDate })).toThrow(/Ngày sinh/);
    expect(ageOn(new Date("1990-11-16T00:00:00Z"), "2026-11-15")).toBe(35);
    expect(ageOn(new Date("1990-11-15T00:00:00Z"), "2026-11-15")).toBe(36);
  });

  it("một PID chỉ nằm một phòng; ra viện rồi tìm lại được để điền sẵn", async () => {
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { dischargedAt: new Date() } });
    const r = await admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(7), dietCode: "BT" });
    await db.admission.update({ where: { id: fx.admissions.b.id }, data: { dischargedAt: new Date() } });
    await expectCode(admitPatient(db, { roomId: fx.rooms.room502.id, label: "Bệnh nhân D", ...P(7), dietCode: "BT" }), "PATIENT_ADMITTED");

    expect(await searchPatients(db, "100000007")).toEqual([{ label: "Bệnh nhân C", pid: "100000007", fullName: "Nguyễn Văn Thử", gender: "NAM", birthDate: "1980-05-20", roomCode: "501" }]);
    expect((await searchPatients(db, "nhân c")).map((h) => h.pid)).toEqual(["100000007"]);
    expect(await searchPatients(db, "1")).toEqual([]);

    await db.admission.update({ where: { id: r.admissionId }, data: { dischargedAt: new Date() } });
    expect((await searchPatients(db, "1000000"))[0].roomCode).toBeNull();
    await admitPatient(db, { roomId: fx.rooms.room502.id, label: "Bệnh nhân C", ...P(7), dietCode: "BT" });
  });

  it("phòng đang có bệnh nhân thì không nhận thêm; ra viện rồi mới nhận được", async () => {
    await expectCode(admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(), dietCode: "BT" }), "ROOM_OCCUPIED");
    await dischargeAdmission(db, { admissionId: fx.admissions.a.id, actor: nurse, at: BEFORE_ALL_CUTOFFS });
    await admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(), dietCode: "BT" });
    const rooms = await wardRooms(db, {});
    expect(rooms.find((r) => r.roomCode === "501")?.admission?.label).toBe("Bệnh nhân C");
  });

  it("chế độ ăn không có thì báo lỗi", async () => {
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { dischargedAt: new Date() } });
    await expectCode(admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(), dietCode: "XYZ" }), "DIET_NOT_FOUND");
  });
});

describe("đổi chế độ ăn", () => {
  it("chọn lại đúng chế độ đang có thì không đánh dấu phiếu; mã lạ thì báo lỗi", async () => {
    const r = await changeDiet(db, { admissionId: fx.admissions.a.id, dietCode: "BT", actor: nurse });
    expect(r.flagged).toBeNull();
    await expectCode(changeDiet(db, { admissionId: fx.admissions.a.id, dietCode: "XYZ", actor: nurse }), "DIET_NOT_FOUND");
  });
});

describe("cấp lại mã", () => {
  it("mã mới dùng được và mở khóa", async () => {
    const now = new Date("2026-11-30T03:00:00Z");
    for (let i = 0; i < 5; i++) {
      await verifyRoomAccess(db, { qrToken: "token-501", code: "0000", now }).catch(() => undefined);
    }
    await expectCode(verifyRoomAccess(db, { qrToken: "token-501", code: "1234", now }), "LOCKED");
    const { verifyCode } = await resetVerifyCode(db, { admissionId: fx.admissions.a.id });
    const ok = await verifyRoomAccess(db, { qrToken: "token-501", code: verifyCode, now });
    expect(ok.admissionId).toBe(fx.admissions.a.id);
  });
});

describe("đếm số lần nhập sai mã", () => {
  const at = (min: number) => new Date(new Date("2026-11-30T03:00:00Z").getTime() + min * 60_000);
  const wrong = (now: Date) => verifyRoomAccess(db, { qrToken: "token-501", code: "0000", now }).then(() => null, (e) => e.code as string);
  const right = (now: Date) => verifyRoomAccess(db, { qrToken: "token-501", code: "1234", now });

  it("sai 4 lần rồi nhập đúng: số lần sai cũ bị xóa, lần sau sai vẫn còn đủ lượt", async () => {
    for (let i = 0; i < 4; i++) expect(await wrong(at(i))).toBe("WRONG_CODE");
    await right(at(5));
    const a = await db.admission.findUniqueOrThrow({ where: { id: fx.admissions.a.id } });
    expect([a.failedAttempts, a.lastFailedAt, a.lockedUntil]).toEqual([0, null, null]);
    // Quét lại lúc khác (hoặc ngay sau đó), sai lần đầu: không bị khóa, còn 4 lần.
    for (const t of [6, 120]) {
      const e = await verifyRoomAccess(db, { qrToken: "token-501", code: "0000", now: at(t) }).catch((x) => x);
      expect([e.code, e.details.remaining]).toEqual(["WRONG_CODE", 4]);
      await right(at(t + 1));
    }
  });

  it("lần sai cách lần trước hơn 15 phút thì đếm lại từ đầu", async () => {
    for (let i = 0; i < 4; i++) await wrong(at(i));
    const e = await verifyRoomAccess(db, { qrToken: "token-501", code: "0000", now: at(30) }).catch((x) => x);
    expect([e.code, e.details.remaining]).toEqual(["WRONG_CODE", 4]);
  });

  it("vẫn khóa khi sai 5 lần liền", async () => {
    for (let i = 0; i < 4; i++) expect(await wrong(at(i))).toBe("WRONG_CODE");
    expect(await wrong(at(4))).toBe("LOCKED");
    await expectCode(right(at(5)), "LOCKED");
  });
});

describe("mã đặt món theo PID", () => {
  it("isPidCode cho biết mã đang dùng có phải 4 số cuối PID (màn nhập mã dùng để chọn lời gợi ý)", async () => {
    expect(isPidCode({ pid: "100000001", verifyCode: "0001" })).toBe(true);
    expect(isPidCode({ pid: "100000001", verifyCode: "1234" })).toBe(false);
    expect(isPidCode({ pid: null, verifyCode: "1234" })).toBe(false);
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { dischargedAt: new Date() } });
    const r = await admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(), dietCode: "BT" });
    expect(isPidCode(await db.admission.findUniqueOrThrow({ where: { id: r.admissionId } }))).toBe(true);
    await resetVerifyCode(db, { admissionId: r.admissionId });
    expect(isPidCode(await db.admission.findUniqueOrThrow({ where: { id: r.admissionId } }))).toBe(false);
  });

  it("mã ban đầu là 4 chữ số cuối PID, cấp mã mới thì ngẫu nhiên và khác mã cũ", async () => {
    expect([pidVerifyCode("TEST0001"), pidVerifyCode("24A00123B"), pidVerifyCode("AB12C"), pidVerifyCode(null)]).toEqual(["0001", "0123", null, null]);
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { dischargedAt: new Date() } });
    const r = await admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(), pid: "250004567", dietCode: "BT" });
    expect(r.verifyCode).toBe("4567");
    for (let i = 0; i < 20; i++) {
      const { verifyCode } = await resetVerifyCode(db, { admissionId: r.admissionId });
      expect(verifyCode).toMatch(/^\d{4}$/);
      expect(verifyCode).not.toBe("4567");
    }
  });
});

describe("kiêng khem theo người bệnh", () => {
  it("lưu khi nhận bệnh nhân và khi sửa; mã lạ bị từ chối", async () => {
    await expectCode(setRestrictions(db, { admissionId: fx.admissions.a.id, restrictions: ["KHONG_CO"] }), "INVALID_TAG");
    await setRestrictions(db, { admissionId: fx.admissions.a.id, restrictions: ["KIENG_BO", "KIENG_BO"] });
    const rooms = await wardRooms(db, {});
    expect(rooms.find((r) => r.roomCode === "501")?.admission?.restrictions).toEqual(["KIENG_BO"]);
  });
});

describe("chuyển phòng", () => {
  it("phiếu từ hôm nay đi theo người bệnh; phòng đang có người thì không chuyển được", async () => {
    const dep = await db.department.findFirstOrThrow();
    const room503 = await db.room.create({ data: { code: "503", departmentId: dep.id, qrToken: "token-503" } });
    const now = BEFORE_ALL_CUTOFFS;
    const o = await saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, actor: { channel: "QR" }, now });
    await expectCode(transferRoom(db, { admissionId: fx.admissions.a.id, toRoomId: fx.rooms.room502.id, now }), "ROOM_OCCUPIED");
    const r = await transferRoom(db, { admissionId: fx.admissions.a.id, toRoomId: room503.id, now });
    expect(r).toEqual({ fromCode: "501", toCode: "503", movedOrders: 1 });
    expect((await db.mealOrder.findUniqueOrThrow({ where: { id: o.orderId } })).roomId).toBe(room503.id);
    const ok = await verifyRoomAccess(db, { qrToken: "token-503", code: "1234", now });
    expect(ok.admissionId).toBe(fx.admissions.a.id);
  });
});

describe("hủy giúp người bệnh theo từng bữa", () => {
  it("xem trước bữa nào hủy được; chỉ hủy những bữa được chọn", async () => {
    const now = new Date("2026-12-01T03:00:00Z"); // 10:00 ngày 1/12: sáng, trưa đã chốt
    const before = BEFORE_ALL_CUTOFFS;
    const ids: number[] = [];
    for (const [day, meal, dish] of [
      [DAY, "TRUA", fx.dishes.com.id],
      [DAY, "TOI", fx.dishes.com.id],
      [NEXT_DAY, "SANG", fx.dishes.pho.id],
    ] as const) {
      ids.push((await saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: day, meal, expectedVersion: null, patient: { dishId: dish }, actor: { channel: "QR" }, now: before })).orderId);
    }
    const list = await upcomingOrders(db, { admissionId: fx.admissions.a.id, now });
    expect(list.map((o) => [o.serviceDate, o.meal, o.locked])).toEqual([
      [DAY, "TRUA", true],
      [DAY, "TOI", false],
      [NEXT_DAY, "SANG", false],
    ]);
    // Người bệnh còn ăn tối trước khi về: chỉ hủy bữa sáng hôm sau (và thử hủy cả bữa trưa đã chốt).
    const r = await cancelUpcomingOrders(db, { admissionId: fx.admissions.a.id, orderIds: [ids[0], ids[2]], reason: "Ra viện tối nay", now, actor: { channel: "NURSE" } });
    expect(r).toEqual({ cancelled: [ids[2]], kept: [ids[0]] });
    expect((await upcomingOrders(db, { admissionId: fx.admissions.a.id, now })).map((o) => o.orderId)).toEqual([ids[0], ids[1]]);
  });
});

describe("mã đặt món và giờ ra viện dự kiến", () => {
  it("mở khóa giữ nguyên mã; cấp mã mới ghi lại giờ cấp", async () => {
    const a = fx.admissions.a;
    await db.admission.update({ where: { id: a.id }, data: { failedAttempts: 5, lockedUntil: new Date(Date.now() + 600_000) } });
    await unlockVerifyCode(db, { admissionId: a.id });
    const after = await db.admission.findUniqueOrThrow({ where: { id: a.id } });
    expect([after.verifyCode, after.failedAttempts, after.lockedUntil]).toEqual([a.verifyCode, 0, null]);
    const before = after.codeIssuedAt;
    await new Promise((r) => setTimeout(r, 5));
    await resetVerifyCode(db, { admissionId: a.id });
    expect((await db.admission.findUniqueOrThrow({ where: { id: a.id } })).codeIssuedAt.getTime()).toBeGreaterThan(before.getTime());
  });

  it("ghi giờ ra viện dự kiến không đóng phòng và không hủy phiếu", async () => {
    const a = fx.admissions.a;
    await saveOrder(db, {
      admissionId: a.id, serviceDate: NEXT_DAY, meal: "TRUA", expectedVersion: null,
      patient: { dishId: fx.dishes.com.id }, actor: { channel: "QR" }, now: BEFORE_ALL_CUTOFFS,
    });
    const at = new Date("2026-12-01T08:00:00Z");
    await setPlannedDischarge(db, { admissionId: a.id, at });
    const rooms = await wardRooms(db, { now: BEFORE_ALL_CUTOFFS });
    const r = rooms.find((x) => x.roomId === fx.rooms.room501.id)!;
    expect(r.admission?.plannedDischargeAt).toEqual(at);
    expect(r.admission?.upcomingOrders).toBe(1);
  });
});

describe("sửa thông tin nhập sai", () => {
  const fix = (admissionId: number, x: Partial<ReturnType<typeof P>> & { reason?: string } = {}) =>
    correctPatient(db, { admissionId, ...P(), reason: "TYPO", by: nurse, ...x });
  const load = (id: number) => db.admission.findUniqueOrThrow({ where: { id } });
  async function admitted(n = 1) {
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { dischargedAt: new Date() } });
    return (await admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(n), dietCode: "BT" })).admissionId;
  }

  it("sửa được đúng một lần; lỗi hoặc không đổi gì thì không mất lượt", async () => {
    const id = await admitted();
    await expectCode(fix(id), "NO_CHANGE");
    await expectCode(fix(id, { fullName: "Trần Thị Mẫu", reason: "constructor" }), "REASON_REQUIRED");
    await expectCode(fix(id, { pid: "12" }), "INVALID_PID");
    expect((await load(id)).infoEditsLeft).toBe(1);
    await fix(id, { fullName: "Trần Thị Mẫu" });
    expect(await load(id)).toMatchObject({ fullName: "Trần Thị Mẫu", label: "Bệnh nhân C", verifyCode: "0001", infoEditsLeft: 0 });
    await expectCode(fix(id, { fullName: "Lê Văn Khác" }), "EDIT_USED");
  });

  it("hai máy cùng lưu: chỉ một máy được", async () => {
    const id = await admitted();
    const r = await Promise.allSettled([fix(id, { fullName: "Trần Thị Mẫu" }), fix(id, { fullName: "Lê Văn Khác" })]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await load(id)).infoEditsLeft).toBe(0);
  });

  it("đổi PID: mã theo PID đổi theo, mã ngẫu nhiên giữ nguyên, PID đang nằm phòng khác bị chặn", async () => {
    const id = await admitted();
    await db.admission.update({ where: { id: fx.admissions.b.id }, data: { pid: "100000009" } });
    await expectCode(fix(id, P(9)), "PATIENT_ADMITTED");
    expect((await fix(id, P(7))).newCode).toBe("0007");
    expect((await searchPatients(db, "100000007")).map((h) => h.roomCode)).toEqual(["501"]);
    await grantPatientEdit(db, { admissionId: id, reason: "STILL_WRONG" });
    const { verifyCode } = await resetVerifyCode(db, { admissionId: id });
    expect((await fix(id, P(8))).newCode).toBeNull();
    expect((await load(id)).verifyCode).toBe(verifyCode);
  });

  it("quản trị chỉ mở thêm khi đã hết lượt; ra viện thì không sửa được", async () => {
    const id = await admitted();
    await expectCode(grantPatientEdit(db, { admissionId: id, reason: "NEW_INFO" }), "EDIT_AVAILABLE");
    await fix(id, { fullName: "Trần Thị Mẫu" });
    await grantPatientEdit(db, { admissionId: id, reason: "NEW_INFO" });
    expect((await load(id)).infoEditsLeft).toBe(1);
    await dischargeAdmission(db, { admissionId: id, actor: nurse });
    await expectCode(fix(id, { fullName: "Lê Văn Khác" }), "ADMISSION_CLOSED");
  });

  it("nhật ký không chứa họ tên, PID cũ hay mới", async () => {
    const id = await admitted();
    await fix(id, { ...P(7), fullName: "Trần Thị Mẫu" });
    const row = await db.auditLog.findFirstOrThrow({ where: { action: "CORRECT_PATIENT", admissionId: id } });
    expect(row.summary).toContain("họ tên, PID");
    for (const secret of ["100000001", "100000007", "Trần Thị Mẫu", "Nguyễn Văn Thử", "0007"]) expect(JSON.stringify(row)).not.toContain(secret);
  });
});
