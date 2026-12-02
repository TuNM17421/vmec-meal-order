import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createStaff, listStaff, updateStaff } from "@/server/admin";
import { createSession, findSession } from "@/server/auth";
import { deviceLabel, getProfile, listMySessions, myActivity, myDepartmentIds, signOutSessions, updateOwnPhoneExt } from "@/server/profile";
import { db, expectCode, seedFixture } from "./helpers";

const IPAD = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

let deptA: number;
let deptB: number;

beforeEach(async () => {
  await seedFixture();
  deptA = (await db.department.findFirstOrThrow()).id;
  deptB = (await db.department.create({ data: { name: "Khoa thứ hai", floor: 6 } })).id;
});
afterAll(async () => {
  await db.$disconnect();
});

async function admin() {
  const { staff } = await createStaff(db, { username: "qt01", displayName: "QT 01", role: "ADMIN" });
  return staff;
}

describe("hồ sơ do quản trị sửa (AD01)", () => {
  it("tạo tài khoản kèm họ tên, mã nhân viên, khoa phụ trách; ô trống lưu null", async () => {
    const { staff } = await createStaff(db, { username: "dd09", displayName: "ĐD 09", role: "NURSE", fullName: " Nguyễn Thử ", employeeCode: "nv-009", departmentIds: [deptB, deptA, deptB] });
    const [row] = (await listStaff(db)).filter((s) => s.id === staff.id);
    expect(row).toMatchObject({ fullName: "Nguyễn Thử", employeeCode: "NV-009", departmentIds: [deptA, deptB] });
    const { staff: plain } = await createStaff(db, { username: "pvp09", displayName: "PVP 09", role: "PVP", fullName: "", employeeCode: "  " });
    expect(plain).toMatchObject({ fullName: null, employeeCode: null });
  });

  it("sửa hồ sơ: đổi khoa phụ trách, ghi nhật ký trước/sau; không đổi gì thì không ghi", async () => {
    const me = await admin();
    const { staff } = await createStaff(db, { username: "dd09", displayName: "ĐD 09", role: "NURSE", departmentIds: [deptA] });
    await updateStaff(db, { id: staff.id, displayName: "ĐD 09", role: "NURSE", fullName: "Trần Thử", employeeCode: "NV9", departmentIds: [deptB], actorId: me.id });
    expect(await myDepartmentIds(db, staff.id)).toEqual([deptB]);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "STAFF_UPDATE" } });
    expect(log.summary).toBe("Cập nhật tài khoản dd09: họ tên; mã nhân viên; khoa phụ trách");
    expect(log.before).toEqual({ fullName: null, employeeCode: null, departmentIds: [deptA] });
    expect(log.after).toEqual({ fullName: "Trần Thử", employeeCode: "NV9", departmentIds: [deptB] });

    await updateStaff(db, { id: staff.id, displayName: "ĐD 09", role: "NURSE", fullName: "Trần Thử", employeeCode: "nv9", departmentIds: [deptB], actorId: me.id });
    expect(await db.auditLog.count({ where: { action: "STAFF_UPDATE" } })).toBe(1);

    // Không gửi trường hồ sơ (form cũ): giữ nguyên.
    await updateStaff(db, { id: staff.id, displayName: "ĐD 10", role: "NURSE", actorId: me.id });
    expect(await getProfile(db, staff.id)).toMatchObject({ displayName: "ĐD 10", fullName: "Trần Thử", employeeCode: "NV9" });
    expect(await myDepartmentIds(db, staff.id)).toEqual([deptB]);
  });

  it("mã nhân viên không trùng; khoa không có thì báo lỗi", async () => {
    const me = await admin();
    await createStaff(db, { username: "dd09", displayName: "ĐD 09", role: "NURSE", employeeCode: "NV1" });
    await expectCode(createStaff(db, { username: "dd10", displayName: "ĐD 10", role: "NURSE", employeeCode: "nv1" }), "CODE_TAKEN");
    const { staff } = await createStaff(db, { username: "dd11", displayName: "ĐD 11", role: "NURSE" });
    await expectCode(updateStaff(db, { id: staff.id, displayName: "ĐD 11", role: "NURSE", employeeCode: "NV1", actorId: me.id }), "CODE_TAKEN");
    await expectCode(updateStaff(db, { id: staff.id, displayName: "ĐD 11", role: "NURSE", departmentIds: [9999], actorId: me.id }), "DEPARTMENT_NOT_FOUND");
    await expect(updateStaff(db, { id: staff.id, displayName: "ĐD 11", role: "NURSE", employeeCode: "có dấu", actorId: me.id })).rejects.toThrow();
  });
});

describe("hồ sơ của tôi", () => {
  it("tự sửa số máy lẻ, ghi nhật ký; sai định dạng thì báo ở ô", async () => {
    const { staff } = await createStaff(db, { username: "bep", displayName: "BT 01", role: "KITCHEN" });
    await updateOwnPhoneExt(db, { staffId: staff.id, phoneExt: " 2315 " });
    expect((await getProfile(db, staff.id)).phoneExt).toBe("2315");
    await updateOwnPhoneExt(db, { staffId: staff.id, phoneExt: "2315" });
    expect(await db.auditLog.count({ where: { action: "PROFILE_UPDATE" } })).toBe(1);
    await expectCode(updateOwnPhoneExt(db, { staffId: staff.id, phoneExt: "abc" }), "CONFIG_INVALID");
    await updateOwnPhoneExt(db, { staffId: staff.id, phoneExt: "" });
    expect((await getProfile(db, staff.id)).phoneExt).toBeNull();
  });

  it("danh sách phiên: máy này lên đầu; đăng xuất máy khác giữ phiên đang dùng, không đụng phiên người khác", async () => {
    const { staff } = await createStaff(db, { username: "dd09", displayName: "ĐD 09", role: "NURSE" });
    const { staff: other } = await createStaff(db, { username: "dd10", displayName: "ĐD 10", role: "NURSE" });
    const mine = await createSession(db, { staffId: staff.id, userAgent: IPAD });
    const old1 = await createSession(db, { staffId: staff.id, userAgent: WIN });
    const old2 = await createSession(db, { staffId: staff.id });
    const theirs = await createSession(db, { staffId: other.id });

    const list = await listMySessions(db, { staffId: staff.id, currentToken: mine.token });
    expect(list.map((s) => [s.device, s.current])).toEqual([
      ["iPad · Safari", true],
      ["Trình duyệt khác", false],
      ["Windows · Chrome", false],
    ]);

    // Đăng xuất một máy: không xóa được phiên của người khác qua id.
    const theirId = (await db.staffSession.findFirstOrThrow({ where: { staffId: other.id } })).id;
    expect(await signOutSessions(db, { staffId: staff.id, currentToken: mine.token, sessionId: theirId })).toBe(0);
    expect(await findSession(db, { token: theirs.token })).not.toBeNull();

    const winId = list.find((s) => s.device.startsWith("Windows"))!.id;
    expect(await signOutSessions(db, { staffId: staff.id, currentToken: mine.token, sessionId: winId })).toBe(1);
    expect(await findSession(db, { token: old1.token })).toBeNull();

    expect(await signOutSessions(db, { staffId: staff.id, currentToken: mine.token })).toBe(1);
    expect(await findSession(db, { token: old2.token })).toBeNull();
    expect(await findSession(db, { token: mine.token })).not.toBeNull();
    expect(await findSession(db, { token: theirs.token })).not.toBeNull();
    expect(await signOutSessions(db, { staffId: staff.id, currentToken: mine.token })).toBe(0);
    expect(await db.auditLog.count({ where: { action: "LOGOUT_OTHERS" } })).toBe(2);
  });

  it("hoạt động gần đây chỉ của mình, bỏ dòng đăng nhập", async () => {
    const { staff } = await createStaff(db, { username: "bep", displayName: "BT 01", role: "KITCHEN" });
    const { staff: other } = await createStaff(db, { username: "pvp", displayName: "PVP 01", role: "PVP" });
    await createSession(db, { staffId: staff.id });
    await updateOwnPhoneExt(db, { staffId: staff.id, phoneExt: "2315" });
    await updateOwnPhoneExt(db, { staffId: other.id, phoneExt: "2316" });
    const rows = await myActivity(db, { staffId: staff.id });
    expect(rows.map((r) => r.summary)).toEqual(["bep tự sửa số máy lẻ"]);
  });

  it("tên máy từ trình duyệt", () => {
    expect(deviceLabel(IPAD)).toBe("iPad · Safari");
    expect(deviceLabel(WIN)).toBe("Windows · Chrome");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toBe("Máy tính bảng Android · Chrome");
    expect(deviceLabel(null)).toBe("Trình duyệt khác");
  });
});
