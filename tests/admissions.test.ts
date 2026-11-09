import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { admitPatient, resetVerifyCode, wardRooms } from "@/server/admissions";
import { changeDiet, dischargeAdmission, verifyRoomAccess } from "@/server/orders";
import { BEFORE_ALL_CUTOFFS, db, expectCode, seedFixture } from "./helpers";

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
      await expectCode(admitPatient(db, { roomId: fx.rooms.room501.id, label, dietCode: "BT" }), "INVALID_LABEL");
    }
    const r = await admitPatient(db, { roomId: fx.rooms.room501.id, label: "  Bệnh nhân   C ", dietCode: "BT" });
    expect(r.verifyCode).toMatch(/^\d{4}$/);
    const a = await db.admission.findUniqueOrThrow({ where: { id: r.admissionId } });
    expect(a.label).toBe("Bệnh nhân C");
  });

  it("phòng đang có bệnh nhân thì không nhận thêm; ra viện rồi mới nhận được", async () => {
    await expectCode(admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", dietCode: "BT" }), "ROOM_OCCUPIED");
    await dischargeAdmission(db, { admissionId: fx.admissions.a.id, actor: nurse, at: BEFORE_ALL_CUTOFFS });
    await admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", dietCode: "BT" });
    const rooms = await wardRooms(db, {});
    expect(rooms.find((r) => r.roomCode === "501")?.admission?.label).toBe("Bệnh nhân C");
  });

  it("chế độ ăn không có thì báo lỗi", async () => {
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { dischargedAt: new Date() } });
    await expectCode(admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", dietCode: "XYZ" }), "DIET_NOT_FOUND");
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
