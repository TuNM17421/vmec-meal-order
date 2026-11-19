import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { admitPatient, resetVerifyCode, setRestrictions, transferRoom } from "@/server/admissions";
import { changeDiet, dischargeAdmission, saveOrder } from "@/server/orders";
import { authenticate, createSession } from "@/server/auth";
import { createStaff } from "@/server/admin";
import { listActivity } from "@/server/activity";
import { hashPassword } from "@/server/password";
import { BEFORE_ALL_CUTOFFS, DAY, P, db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
let nurseId: number;
let adminId: number;
const today = new Date().toISOString().slice(0, 10);
const wide = { from: "2020-01-01", to: "2099-12-31" };

beforeEach(async () => {
  fx = await seedFixture();
  nurseId = (await db.staffUser.create({ data: { username: "dd01", displayName: "ĐD 01", role: "NURSE", passwordHash: hashPassword("mat-khau-dung") } })).id;
  adminId = (await db.staffUser.create({ data: { username: "qt01", displayName: "QT 01", role: "ADMIN", passwordHash: "x" } })).id;
});
afterAll(async () => {
  await db.$disconnect();
});

const nurse = () => ({ channel: "NURSE" as const, userId: nurseId });
const logs = () => db.auditLog.findMany({ orderBy: { id: "asc" } });

describe("nhật ký chỉ thêm dòng", () => {
  it("không sửa, không xóa được, kể cả bằng SQL", async () => {
    await db.auditLog.create({ data: { actorRole: "SYSTEM", category: "CONFIG", action: "TEST", summary: "thử" } });
    await expect(db.$executeRawUnsafe(`UPDATE "audit_log" SET summary = 'sửa'`)).rejects.toThrow(/chỉ được thêm/);
    await expect(db.$executeRawUnsafe(`DELETE FROM "audit_log"`)).rejects.toThrow(/chỉ được thêm/);
    await expect(db.$executeRawUnsafe(`TRUNCATE "audit_log"`)).rejects.toThrow(/chỉ được thêm/);
    expect((await logs()).map((l) => l.summary)).toEqual(["thử"]);
  });
});

describe("ghi nhật ký người bệnh", () => {
  it("nhận, đổi kiêng, chuyển phòng, đổi chế độ ăn, cấp mã, ra viện: ghi ai làm, phòng, không ghi PID hay mã", async () => {
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { dischargedAt: new Date() } });
    const r = await admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(7), dietCode: "BT", by: nurse() });
    await setRestrictions(db, { admissionId: r.admissionId, restrictions: ["KIENG_BO"], by: nurse() });
    await setRestrictions(db, { admissionId: r.admissionId, restrictions: ["KIENG_BO"], by: nurse() }); // không đổi: không ghi
    const room = await db.room.create({ data: { code: "509", departmentId: fx.rooms.room501.departmentId, qrToken: "token-509" } });
    await transferRoom(db, { admissionId: r.admissionId, toRoomId: room.id, by: nurse() });
    await changeDiet(db, { admissionId: r.admissionId, dietCode: "BT", actor: nurse() }); // không đổi
    const { verifyCode } = await resetVerifyCode(db, { admissionId: r.admissionId, by: nurse() });
    await dischargeAdmission(db, { admissionId: r.admissionId, actor: nurse() });

    const l = await logs();
    expect(l.map((x) => [x.action, x.roomCode, x.subject, x.actorName, x.actorRole])).toEqual([
      ["ADMIT", "501", "Bệnh nhân C", "ĐD 01 (dd01)", "NURSE"],
      ["SET_RESTRICTIONS", "501", "Bệnh nhân C", "ĐD 01 (dd01)", "NURSE"],
      ["TRANSFER", "509", "Bệnh nhân C", "ĐD 01 (dd01)", "NURSE"],
      ["RESET_CODE", "509", "Bệnh nhân C", "ĐD 01 (dd01)", "NURSE"],
      ["DISCHARGE", "509", "Bệnh nhân C", "ĐD 01 (dd01)", "NURSE"],
    ]);
    const text = JSON.stringify(l);
    expect(text).not.toContain("100000007");
    expect(text).not.toContain(`"${verifyCode}"`);
    expect(l[2]).toMatchObject({ before: { room: "501" }, after: { room: "509", movedOrders: 0 } });
  });

  it("thao tác lỗi thì không có dòng nhật ký", async () => {
    await expectCode(admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(8), dietCode: "BT", by: nurse() }), "ROOM_OCCUPIED");
    expect(await logs()).toEqual([]);
  });

  it("tên người làm giữ nguyên dù sau này đổi tên tài khoản", async () => {
    await changeDiet(db, { admissionId: fx.admissions.a.id, dietCode: "DD", actor: nurse() }).catch(() => undefined);
    await db.dietCode.upsert({ where: { code: "DTD" }, create: { code: "DTD", name: "Đái tháo đường" }, update: {} });
    await changeDiet(db, { admissionId: fx.admissions.a.id, dietCode: "DTD", actor: nurse() });
    await db.staffUser.update({ where: { id: nurseId }, data: { displayName: "Tên mới" } });
    const l = (await logs()).filter((x) => x.action === "CHANGE_DIET");
    expect(l.map((x) => [x.actorName, x.before, x.after])).toEqual([["ĐD 01 (dd01)", { dietCode: "BT" }, { dietCode: "DTD" }]]);
  });
});

describe("đăng nhập, tài khoản", () => {
  it("ghi đăng nhập sai, khóa, đăng nhập đúng; tạo tài khoản", async () => {
    await expectCode(authenticate(db, { username: "khong-co", password: "x" }), "LOGIN_FAILED");
    await expectCode(authenticate(db, { username: "dd01", password: "sai" }), "LOGIN_FAILED");
    const s = await authenticate(db, { username: "dd01", password: "mat-khau-dung" });
    await createSession(db, { staffId: s.id });
    await createStaff(db, { username: "bep09", displayName: "Bếp 09", role: "KITCHEN" }, { channel: "SYSTEM", userId: adminId });
    expect((await logs()).map((x) => [x.category, x.action, x.subject, x.actorName])).toEqual([
      ["LOGIN", "LOGIN_FAILED", "khong-co", null],
      ["LOGIN", "LOGIN_FAILED", "dd01", null],
      ["LOGIN", "LOGIN", "dd01", "ĐD 01 (dd01)"],
      ["ACCOUNT", "STAFF_CREATE", "bep09", "QT 01 (qt01)"],
    ]);
    // Không lưu mật khẩu vào nhật ký.
    expect(JSON.stringify(await logs())).not.toMatch(/mat-khau|passwordHash/);
  });
});

describe("màn nhật ký", () => {
  it("gộp lịch sử phiếu với nhật ký, lọc theo phòng, loại, người làm", async () => {
    await setRestrictions(db, { admissionId: fx.admissions.b.id, restrictions: ["KIENG_BO"], by: nurse() });
    await saveOrder(db, {
      admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA", expectedVersion: null,
      patient: { dishId: fx.dishes.com.id, tags: [] }, guests: [], actor: nurse(), now: BEFORE_ALL_CUTOFFS,
    });
    const all = await listActivity(db, wide);
    expect(all.rows.map((r) => [r.category, r.roomCode, r.actorName])).toEqual([
      ["ORDER", "501", "ĐD 01 (dd01)"],
      ["ADMISSION", "502", "ĐD 01 (dd01)"],
    ]);
    expect(all.rows[0].summary).toBe("Đặt suất bữa trưa 01/12 của Bệnh nhân A");
    expect(all.rows[0].details).toEqual(["Sau: BN: Cơm"]);
    expect((await listActivity(db, { ...wide, roomCode: "502" })).rows.map((r) => r.category)).toEqual(["ADMISSION"]);
    expect((await listActivity(db, { ...wide, category: "ORDER" })).rows).toHaveLength(1);
    expect((await listActivity(db, { ...wide, actorId: adminId })).rows).toHaveLength(0);
    expect((await listActivity(db, { ...wide, q: "bệnh nhân b" })).rows.map((r) => r.roomCode)).toEqual(["502"]);
    expect((await listActivity(db, { from: today, to: today })).rows).toHaveLength(2);
  });
});
