import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { liveVersion } from "@/server/live";
import { saveOrder } from "@/server/orders";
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
});
