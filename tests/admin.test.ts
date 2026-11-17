import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  addRoom,
  codeFromLabel,
  createStaff,
  getMealConfig,
  listStaff,
  markQrPrinted,
  resetStaffPassword,
  rotateRoomQr,
  saveDiet,
  saveMealConfig,
  saveTag,
  setCatalogActive,
  setRoomActive,
  setStaffActive,
  updateDepartment,
  updateRoom,
  updateStaff,
} from "@/server/admin";
import { authenticate, changeOwnPassword, createSession, findSession } from "@/server/auth";
import { saveOrder } from "@/server/orders";
import { openPatientSession, findPatientSession } from "@/server/patient";
import { DAY, db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("tài khoản (AD01)", () => {
  it("thêm tài khoản với mật khẩu tạm, đặt lại mật khẩu thì đăng xuất mọi phiên", async () => {
    const { staff, password } = await createStaff(db, { username: " PVP05 ", displayName: "PVP 05", role: "PVP" });
    expect(staff.username).toBe("pvp05");
    expect(password).toMatch(/^[a-z2-9]{10}$/);
    await expectCode(createStaff(db, { username: "pvp05", displayName: "PVP 05", role: "PVP" }), "USERNAME_TAKEN");
    await expect(authenticate(db, { username: "pvp05", password })).resolves.toMatchObject({ role: "PVP" });

    const { token } = await createSession(db, { staffId: staff.id });
    const reset = await resetStaffPassword(db, { id: staff.id });
    expect(await findSession(db, { token })).toBeNull();
    await expectCode(authenticate(db, { username: "pvp05", password }), "LOGIN_FAILED");
    await expect(authenticate(db, { username: "pvp05", password: reset.password })).resolves.toBeTruthy();
  });

  it("mật khẩu tạm buộc đổi ở lần đăng nhập đầu, đổi xong thì thôi; ghi lần đăng nhập gần nhất", async () => {
    const { staff, password } = await createStaff(db, { username: "dd20", displayName: "ĐD 20", role: "NURSE" });
    expect(await authenticate(db, { username: "dd20", password })).toMatchObject({ mustChangePassword: true });
    const { token } = await createSession(db, { staffId: staff.id });
    expect(await findSession(db, { token })).toMatchObject({ mustChangePassword: true });
    expect((await listStaff(db)).find((s) => s.id === staff.id)?.lastLoginAt).toBeInstanceOf(Date);

    await changeOwnPassword(db, { staffId: staff.id, current: password, next: "mat-khau-rieng-1", keepToken: token });
    expect(await findSession(db, { token })).toMatchObject({ mustChangePassword: false });

    const reset = await resetStaffPassword(db, { id: staff.id });
    expect(reset.username).toBe("dd20");
    expect(await authenticate(db, { username: "dd20", password: reset.password })).toMatchObject({ mustChangePassword: true });
  });

  it("khóa tài khoản thì không đăng nhập được, không tự khóa hay tự đổi vai trò", async () => {
    const admin = (await createStaff(db, { username: "ad01", displayName: "AD 01", role: "ADMIN" })).staff;
    const { staff, password } = await createStaff(db, { username: "bep04", displayName: "Bếp 04", role: "KITCHEN" });
    const { token } = await createSession(db, { staffId: staff.id });
    await setStaffActive(db, { id: staff.id, active: false, actorId: admin.id });
    expect(await findSession(db, { token })).toBeNull();
    await expectCode(authenticate(db, { username: "bep04", password }), "LOGIN_FAILED");
    expect((await listStaff(db)).find((s) => s.id === staff.id)).toMatchObject({ active: false });

    await expectCode(setStaffActive(db, { id: admin.id, active: false, actorId: admin.id }), "CANNOT_CHANGE_SELF");
    await expectCode(updateStaff(db, { id: admin.id, displayName: "AD", role: "NURSE", actorId: admin.id }), "CANNOT_CHANGE_SELF");
    await updateStaff(db, { id: staff.id, displayName: "Bếp trưởng 04", role: "KITCHEN", actorId: admin.id });
  });
});

describe("phòng và mã QR (AD02)", () => {
  it("thêm phòng, đổi mã QR làm tờ cũ và phiên người nhà hết hiệu lực", async () => {
    const dep = fx.rooms.room501.departmentId;
    const r = await addRoom(db, { code: "503a", departmentId: dep });
    expect(r.code).toBe("503A");
    await expectCode(addRoom(db, { code: "501", departmentId: dep }), "ROOM_EXISTS");

    const s = await openPatientSession(db, { qrToken: "token-501", code: "1234" });
    expect(await findPatientSession(db, { qrToken: "token-501", token: s.token })).not.toBeNull();
    await markQrPrinted(db, { roomIds: [fx.rooms.room501.id] });
    const rotated = await rotateRoomQr(db, { roomId: fx.rooms.room501.id });
    expect(rotated.qrToken).not.toBe("token-501");
    expect(rotated.qrPrintedAt).toBeNull();
    expect(await findPatientSession(db, { qrToken: "token-501", token: s.token })).toBeNull();
  });
});

describe("sửa và ngừng dùng (AD02, AD03)", () => {
  it("sửa phòng, khoa; ngừng dùng phòng trống; trùng số phòng báo ở ô số phòng", async () => {
    const dep = fx.rooms.room501.departmentId;
    await markQrPrinted(db, { roomIds: [fx.rooms.room502.id] });
    const r = await updateRoom(db, { id: fx.rooms.room502.id, code: "502b", tier: "VVIP" });
    expect(r).toMatchObject({ code: "502B", tier: "VVIP", qrPrintedAt: null });
    const dup = await expectCode(updateRoom(db, { id: fx.rooms.room502.id, code: "501", tier: "THUONG" }), "ROOM_EXISTS");
    expect(dup.details).toMatchObject({ field: "code" });
    expect(await updateDepartment(db, { id: dep, name: "Khoa thử", floor: 5 })).toMatchObject({ name: "Khoa thử", floor: 5 });

    // 501 có người bệnh: chưa ngừng dùng được. 502B trống: ngừng dùng thì không nhận bệnh nhân được, dùng lại thì được.
    await expectCode(setRoomActive(db, { id: fx.rooms.room501.id, active: false }), "ROOM_OCCUPIED");
    const empty = await db.room.create({ data: { code: "509", departmentId: dep, qrToken: "token-509" } });
    await setRoomActive(db, { id: empty.id, active: false });
    expect((await addRoom(db, { code: "510", departmentId: dep, tier: "TONG_THONG" })).tier).toBe("TONG_THONG");
    await setRoomActive(db, { id: empty.id, active: true });
  });

  it("chế độ ăn, mục kiêng chỉ ngừng dùng được khi không còn bệnh nhân nào dùng", async () => {
    const { a } = fx.admissions;
    const inUse = await db.admission.findUniqueOrThrow({ where: { id: a.id } });
    await expectCode(setCatalogActive(db, { kind: "diet", code: inUse.dietCode, active: false }), "IN_USE");
    const d = await saveDiet(db, { name: "Ăn qua sonde" });
    expect((await setCatalogActive(db, { kind: "diet", code: d.code, active: false })).active).toBe(false);
    const t = await saveTag(db, { label: "Dị ứng sữa" });
    await db.admission.update({ where: { id: a.id }, data: { restrictions: [t.code] } });
    await expectCode(setCatalogActive(db, { kind: "tag", code: t.code, active: false }), "IN_USE");
    await db.admission.update({ where: { id: a.id }, data: { restrictions: [] } });
    expect((await setCatalogActive(db, { kind: "tag", code: t.code, active: false })).active).toBe(false);
  });
});

describe("cấu hình (AD03)", () => {
  // 10:00 VN 30/11.
  const now = new Date("2026-11-30T03:00:00Z");

  it("giờ chốt mới hẹn ngày áp dụng để không bữa nào đang mở bị khóa sớm", async () => {
    // Sáng chốt 20:00 hôm trước -> 19:00 hôm trước: bữa sáng 1/12 chốt 30/11 nên hẹn từ 2/12.
    // Trưa 09:00 -> 08:30 cùng ngày: hẹn từ 1/12.
    const r = await saveMealConfig(db, {
      now,
      meals: [
        { meal: "SANG", dayOffset: -1, time: "19:00", usualMax: 3 },
        { meal: "TRUA", dayOffset: 0, time: "08:30", usualMax: 5 },
        { meal: "TOI", dayOffset: 0, time: "14:00", usualMax: 4 },
      ],
    });
    expect(r.changes).toEqual([{ meal: "SANG", from: "2026-12-02" }, { meal: "TRUA", from: "2026-12-01" }]);
    const c = await getMealConfig(db, { now });
    expect(c.map((m) => [m.meal, m.time, m.usualMax, m.next?.time, m.next?.from])).toEqual([
      ["SANG", "20:00", 3, "19:00", "2026-12-02"],
      ["TRUA", "09:00", 5, "08:30", "2026-12-01"],
      ["TOI", "14:00", 4, undefined, undefined],
    ]);

    // Bữa trưa 1/12 khóa từ 08:30, bữa trưa 30/11 vẫn theo 09:00.
    const at0845 = new Date("2026-12-01T01:45:00Z");
    await expectCode(
      saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, actor: { channel: "QR" }, now: at0845 }),
      "CUTOFF_PASSED",
    );

    // Tới ngày áp dụng thì gộp vào giờ chốt hiện tại; đặt lại như cũ thì bỏ hẹn.
    const later = await getMealConfig(db, { now: new Date("2026-12-01T03:00:00Z") });
    expect(later.find((m) => m.meal === "TRUA")).toMatchObject({ time: "08:30", next: null });
    await saveMealConfig(db, { now, meals: [{ meal: "SANG", dayOffset: -1, time: "20:00", usualMax: 3 }] });
    expect((await getMealConfig(db, { now })).find((m) => m.meal === "SANG")!.next).toBeNull();
  });

  it("giờ chốt phải trước giờ phát", async () => {
    await expectCode(saveMealConfig(db, { now, meals: [{ meal: "TRUA", dayOffset: 0, time: "11:30", usualMax: 4 }] }), "CONFIG_INVALID");
  });

  it("thêm chế độ ăn và kiêng khem, mã tự sinh không dấu", async () => {
    expect(codeFromLabel("Ăn mềm, xay nhỏ")).toBe("AN_MEM_XAY_NHO");
    expect(codeFromLabel("Đái tháo đường")).toBe("DAI_THAO_DUONG");
    await saveDiet(db, { name: "Ăn mềm" });
    await expectCode(saveDiet(db, { name: "ăn mềm" }), "CODE_TAKEN");
    await saveDiet(db, { code: "AN_MEM", name: "Ăn mềm (xay)" });
    expect(await db.dietCode.findUnique({ where: { code: "AN_MEM" } })).toMatchObject({ name: "Ăn mềm (xay)" });
    await saveTag(db, { label: "Dị ứng sữa" });
    expect(await db.restrictionTag.findUnique({ where: { code: "DI_UNG_SUA" } })).toBeTruthy();
  });
});
