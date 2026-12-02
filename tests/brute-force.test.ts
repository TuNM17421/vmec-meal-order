import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { authenticate, changeOwnPassword, MAX_LOGIN_ATTEMPTS } from "@/server/auth";
import { openPatientSession, patientSaveOrder } from "@/server/patient";
import { MAX_CODE_ATTEMPTS, verifyRoomAccess } from "@/server/orders";
import { hashPassword, hashPasswordAsync, passwordProblem, verifyPassword } from "@/server/password";
import { clientIp, createGate, createLimiter } from "@/server/rate-limit";
import { BEFORE_ALL_CUTOFFS, DAY, db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
let staffId: number;
const now = BEFORE_ALL_CUTOFFS;
const later = new Date(now.getTime() + 16 * 60_000);
const PW = "mat-khau-dung-1";
const code = (e: unknown) => (e as { code?: string }).code ?? String(e);
/** Gửi n việc cùng lúc, đếm theo mã kết quả. */
async function burst(n: number, f: (i: number) => Promise<unknown>) {
  const out: Record<string, number> = {};
  for (const r of await Promise.all(Array.from({ length: n }, (_, i) => f(i).then(() => "OK", code)))) out[r] = (out[r] ?? 0) + 1;
  return out;
}

beforeEach(async () => {
  fx = await seedFixture();
  staffId = (await db.staffUser.create({ data: { username: "dd01", displayName: "ĐD 01", role: "NURSE", passwordHash: hashPassword(PW) } })).id;
});
afterAll(() => db.$disconnect());

describe("dò song song", () => {
  it("mật khẩu: 30 lần sai cùng lúc chỉ được thử tối đa 5, rồi khóa cả mật khẩu đúng", async () => {
    const r = await burst(30, (i) => authenticate(db, { username: "dd01", password: `sai${i}`, now }));
    expect(r).toEqual({ LOGIN_FAILED: MAX_LOGIN_ATTEMPTS - 1, LOGIN_LOCKED: 30 - MAX_LOGIN_ATTEMPTS + 1 });
    expect(await db.auditLog.count({ where: { action: { in: ["LOGIN_FAILED", "LOGIN_LOCKED"] } } })).toBe(MAX_LOGIN_ATTEMPTS);
    await expectCode(authenticate(db, { username: "dd01", password: PW, now }), "LOGIN_LOCKED");
    await authenticate(db, { username: "dd01", password: PW, now: later });
  });

  it("mật khẩu: lần thử thứ 5 đúng thì vào được và hết khóa", async () => {
    for (let i = 0; i < 4; i++) await expectCode(authenticate(db, { username: "dd01", password: "sai", now }), "LOGIN_FAILED");
    await authenticate(db, { username: "dd01", password: PW, now });
    expect(await db.staffUser.findUniqueOrThrow({ where: { id: staffId } })).toMatchObject({ failedAttempts: 0, lockedUntil: null });
  });

  it("mã 4 số: 300 mã cùng lúc chỉ được thử tối đa 5; hết khóa lại được đúng 5 lần", async () => {
    for (const at of [now, later]) {
      const r = await burst(300, (i) => verifyRoomAccess(db, { qrToken: "token-501", code: String(5000 + i), now: at }));
      expect(r).toEqual({ WRONG_CODE: MAX_CODE_ATTEMPTS - 1, LOCKED: 300 - MAX_CODE_ATTEMPTS + 1 });
      await expectCode(openPatientSession(db, { qrToken: "token-501", code: "1234", now: at }), "LOCKED");
    }
    // Phòng khác không bị khóa lây.
    await verifyRoomAccess(db, { qrToken: "token-502", code: "5678", now });
  });

  it("đổi mật khẩu: dò mật khẩu đang dùng cũng bị khóa, kể cả song song", async () => {
    const r = await burst(20, (i) => changeOwnPassword(db, { staffId, current: `sai${i}`, next: "con-meo-vang-7", now }));
    expect(r).toEqual({ WRONG_PASSWORD: MAX_LOGIN_ATTEMPTS - 1, LOGIN_LOCKED: 20 - MAX_LOGIN_ATTEMPTS + 1 });
    await expectCode(changeOwnPassword(db, { staffId, current: PW, next: "con-meo-vang-7", now }), "LOGIN_LOCKED");
    await changeOwnPassword(db, { staffId, current: PW, next: "con-meo-vang-7", now: later });
  });

  it("máy chủ bận thì không mất lượt và không khóa người dùng", async () => {
    const jobs = Promise.allSettled(Array.from({ length: 60 }, () => hashPasswordAsync("x")));
    const err = await authenticate(db, { username: "dd01", password: PW, now }).then(() => "OK", code);
    const done = await jobs;
    expect(done.some((d) => d.status === "rejected")).toBe(true);
    expect(["OK", "TOO_MANY_REQUESTS"]).toContain(err);
    expect(await db.staffUser.findUniqueOrThrow({ where: { id: staffId } })).toMatchObject({ failedAttempts: 0, lockedUntil: null });
  });
});

describe("mật khẩu mới", () => {
  it("từ chối mật khẩu dễ đoán, nhận mật khẩu thường", () => {
    for (const p of ["1234567", "12345678", "aaaaaaaa", "abcdefgh", "password1", "matkhau123", "Mật khẩu 123", "Vinmec2026", "vinmec@123", "admin12345", "dd01-cua-toi-9", "a1a1a1a1"]) expect([p, passwordProblem(p, "dd01")]).toEqual([p, expect.any(String)]);
    for (const p of ["con-meo-vang-7", "mat-khau-moi-1", "Trời xanh 2026", "k3nfw2pq9x"]) expect([p, passwordProblem(p, "dd01")]).toEqual([p, null]);
  });
  it("bản băm cũ vẫn đăng nhập được", async () => {
    expect(await verifyPassword(PW, hashPassword(PW))).toBe(true);
    expect(await verifyPassword("x", await hashPasswordAsync(PW))).toBe(false);
  });
});

describe("giới hạn tốc độ", () => {
  it("đếm theo khóa, hết cửa sổ thì đếm lại, không phình bộ nhớ", () => {
    const hit = createLimiter(2, 1000, 3);
    expect([hit("a", 0), hit("a", 1), hit("a", 2), hit("b", 2), hit("a", 1000)]).toEqual([true, true, false, true, true]);
    for (let i = 0; i < 100; i++) hit(`k${i}`, 1001);
    expect(hit("k99", 1001)).toBe(true);
  });
  it("chạy đúng số việc cùng lúc, quá hàng chờ thì từ chối, lỗi không làm kẹt chỗ", async () => {
    const gate = createGate(2, 3);
    let running = 0;
    let peak = 0;
    const job = async () => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      throw new Error("x");
    };
    const r = await Promise.allSettled(Array.from({ length: 8 }, () => gate(job)));
    expect(peak).toBe(2);
    expect(r.filter((x) => x.status === "fulfilled" && x.value === null)).toHaveLength(3);
    expect(await gate(async () => 1)).toEqual({ value: 1 });
  });
  it("địa chỉ lấy mục cuối do proxy ghi, không tin phần trình duyệt tự khai", () => {
    expect(clientIp("1.1.1.1, 9.9.9.9")).toBe("9.9.9.9");
    expect(clientIp(null)).toBe("unknown");
  });
});

describe("người nhà đặt trước tối đa 4 ngày", () => {
  it("ngày quá xa hoặc đã qua bị từ chối dù có thực đơn", async () => {
    const save = (serviceDate: string) =>
      patientSaveOrder(db, { admissionId: fx.admissions.a.id, serviceDate, meal: "SANG", expectedVersion: null, patientDishId: fx.dishes.chao.id, tags: [], guests: [], now });
    for (const d of ["2026-12-03", "2026-12-04", "2026-11-29"]) await db.menuItem.create({ data: { serviceDate: new Date(d), meal: "SANG", dishId: fx.dishes.chao.id } });
    await save(DAY);
    await save("2026-12-03");
    await expect(save("2026-12-04")).rejects.toThrow(/4 ngày/);
    await expect(save("2026-11-29")).rejects.toThrow(/4 ngày/);
  });
});
