import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { authenticate, canAccess, createSession, deleteSession, findSession, SESSION_HOURS } from "@/server/auth";
import { hashPassword } from "@/server/password";
import { db, expectCode, resetDb } from "./helpers";

const now = new Date("2026-12-01T01:00:00Z");
let staffId: number;

beforeEach(async () => {
  await resetDb();
  const s = await db.staffUser.create({
    data: { username: "bep", displayName: "Bếp", role: "KITCHEN", passwordHash: hashPassword("dung-mat-khau") },
  });
  staffId = s.id;
});
afterAll(async () => {
  await db.$disconnect();
});

describe("đăng nhập", () => {
  it("đúng mật khẩu thì vào được, tên không phân biệt hoa thường", async () => {
    const s = await authenticate(db, { username: " BEP ", password: "dung-mat-khau", now });
    expect(s).toMatchObject({ username: "bep", role: "KITCHEN" });
  });

  it("sai tên hoặc sai mật khẩu báo cùng một lỗi", async () => {
    const a = await expectCode(authenticate(db, { username: "khongco", password: "x", now }), "LOGIN_FAILED");
    const b = await expectCode(authenticate(db, { username: "bep", password: "x", now }), "LOGIN_FAILED");
    expect(a.message).toBe(b.message);
  });

  it("sai 5 lần thì khóa 15 phút, kể cả nhập đúng", async () => {
    for (let i = 0; i < 4; i++) await expectCode(authenticate(db, { username: "bep", password: "x", now }), "LOGIN_FAILED");
    await expectCode(authenticate(db, { username: "bep", password: "x", now }), "LOGIN_LOCKED");
    await expectCode(authenticate(db, { username: "bep", password: "dung-mat-khau", now }), "LOGIN_LOCKED");
    const later = new Date(now.getTime() + 16 * 60_000);
    await authenticate(db, { username: "bep", password: "dung-mat-khau", now: later });
  });

  it("tài khoản ngừng dùng không đăng nhập được", async () => {
    await db.staffUser.update({ where: { id: staffId }, data: { active: false } });
    await expectCode(authenticate(db, { username: "bep", password: "dung-mat-khau", now }), "LOGIN_FAILED");
  });
});

describe("phiên đăng nhập", () => {
  it("token chỉ lưu dạng băm, hết hạn sau 12 giờ, đăng xuất thì mất", async () => {
    const { token } = await createSession(db, { staffId, now });
    const row = await db.staffSession.findFirstOrThrow();
    expect(row.tokenHash).not.toContain(token);
    expect((await findSession(db, { token, now }))?.id).toBe(staffId);
    expect(await findSession(db, { token: token + "x", now })).toBeNull();
    const expired = new Date(now.getTime() + SESSION_HOURS * 3600_000);
    expect(await findSession(db, { token, now: expired })).toBeNull();
    await deleteSession(db, { token });
    expect(await findSession(db, { token, now })).toBeNull();
  });

  it("quyền theo vai trò", () => {
    expect(canAccess("KITCHEN", "kitchen")).toBe(true);
    expect(canAccess("KITCHEN", "nurse")).toBe(false);
    expect(canAccess("NURSE", "nurse")).toBe(true);
    expect(canAccess("PVP", "kitchen")).toBe(false);
    expect(canAccess("ADMIN", "kitchen")).toBe(true);
    expect(canAccess("PVP", "any")).toBe(true);
  });
});
