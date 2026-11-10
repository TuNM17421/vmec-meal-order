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
  setStaffActive,
  updateStaff,
} from "@/server/admin";
import { authenticate, createSession, findSession } from "@/server/auth";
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
