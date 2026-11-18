import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Cookie "may" của yêu cầu giả lập: máy nào đang gọi server action.
let cookieDevice: string | undefined;
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (cookieDevice ? { value: cookieDevice } : undefined) }) }));
import { liveVersion } from "@/server/live";
import { saveOrder } from "@/server/orders";
import { db as appDb } from "@/server/db";
import { BEFORE_ALL_CUTOFFS, DAY, db, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("màn hình tự cập nhật", () => {
  it("thay đổi ở một phòng báo cho phòng, khoa và bếp; không báo cho khoa khác hay phòng khác", async () => {
    const { a } = fx.admissions;
    const { room501, room502 } = fx.rooms;
    const other = await db.department.create({ data: { name: "Khoa khác", floor: 2 } });
    const read = async () =>
      Object.fromEntries(
        await Promise.all(
          [`phong:${room501.id}`, `phong:${room502.id}`, `khoa:${room501.departmentId}`, `khoa:${other.id}`, "chung", "tat-ca"].map(async (s) => [s, await liveVersion(db, [s])]),
        ),
      );
    const before = await read();
    // Người nhà phòng 501 đặt món.
    await saveOrder(db, { admissionId: a.id, serviceDate: DAY, meal: "SANG", expectedVersion: null, patient: { dishId: fx.dishes.chao.id }, actor: { channel: "QR" }, now: BEFORE_ALL_CUTOFFS });
    const after = await read();
    expect(after[`phong:${room501.id}`]).not.toBe(before[`phong:${room501.id}`]);
    expect(after[`khoa:${room501.departmentId}`]).not.toBe(before[`khoa:${room501.departmentId}`]);
    expect(after["tat-ca"]).not.toBe(before["tat-ca"]);
    expect(after[`phong:${room502.id}`]).toBe(before[`phong:${room502.id}`]);
    expect(after[`khoa:${other.id}`]).toBe(before[`khoa:${other.id}`]);
    expect(after.chung).toBe(before.chung);

    // Bếp đổi món: mọi khoa (qua phạm vi chung) đều biết.
    await db.dish.update({ where: { id: fx.dishes.chao.id }, data: { name: "Cháo sườn" } });
    const last = await read();
    expect(last.chung).not.toBe(after.chung);
    expect(await liveVersion(db, [`khoa:${other.id}`, "chung"])).toBe(last.chung);
  });

  it("chuyển phòng sang khoa khác báo cho cả hai khoa", async () => {
    const other = await db.department.create({ data: { name: "Khoa khác", floor: 2 } });
    const room = await db.room.create({ data: { code: "201", departmentId: other.id, qrToken: "token-201" } });
    const v1 = await liveVersion(db, [`khoa:${fx.rooms.room501.departmentId}`]);
    const v2 = await liveVersion(db, [`khoa:${other.id}`]);
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { roomId: room.id } });
    expect(await liveVersion(db, [`khoa:${fx.rooms.room501.departmentId}`])).not.toBe(v1);
    expect(await liveVersion(db, [`khoa:${other.id}`])).not.toBe(v2);
  });

  it("máy vừa lưu không thấy thay đổi của chính mình; máy khác thấy (BN, PVP dùng chung tài khoản)", async () => {
    const A = "may-A-0123456789ab", B = "may-B-0123456789ab";
    const scope = [`khoa:${fx.rooms.room501.departmentId}`, "chung"];
    const [a0, b0] = [await liveVersion(db, scope, A), await liveVersion(db, scope, B)];
    // Máy A lưu phiếu qua giao dịch (server/db.ts gắn mã máy A).
    cookieDevice = A;
    await saveOrder(appDb, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "SANG", expectedVersion: null, patient: { dishId: fx.dishes.chao.id }, actor: { channel: "PVP" }, now: BEFORE_ALL_CUTOFFS });
    expect(await liveVersion(db, scope, A)).toBe(a0);
    const b1 = await liveVersion(db, scope, B);
    expect(b1).not.toBe(b0);
    // Giao dịch dạng mảng cũng gắn mã máy; mã máy chỉ có hiệu lực trong giao dịch đó.
    cookieDevice = B;
    await appDb.$transaction([appDb.admission.update({ where: { id: fx.admissions.a.id }, data: { failedAttempts: 0 } })]);
    expect(await liveVersion(db, scope, B)).toBe(b1);
    expect(await liveVersion(db, scope, A)).not.toBe(a0);
    // Không có mã máy (job, seed): mọi máy đều thấy.
    cookieDevice = undefined;
    const [a2, b2] = [await liveVersion(db, scope, A), await liveVersion(db, scope, B)];
    await appDb.dish.update({ where: { id: fx.dishes.chao.id }, data: { name: "Cháo sườn" } });
    expect(await liveVersion(db, scope, A)).not.toBe(a2);
    expect(await liveVersion(db, scope, B)).not.toBe(b2);
  });
});
