import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { admitPatient, searchPatients } from "@/server/admissions";
import { blindIndex, decrypt, encrypt, isEncrypted } from "@/server/field-crypto";
import { saveOrder } from "@/server/orders";
import { encryptExisting } from "../scripts/encrypt-existing";
import { BEFORE_ALL_CUTOFFS, DAY, P, SIG, db, expectCode, seedFixture } from "./helpers";

/** Client không có extension: thấy đúng thứ nằm trong DB. */
const raw = new PrismaClient();
type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const now = BEFORE_ALL_CUTOFFS;

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await Promise.all([db.$disconnect(), raw.$disconnect()]);
});

describe("field-crypto", () => {
  it("mã hóa ra chuỗi khác nhau mỗi lần, giải mã đúng, chữ trần cũ đọc nguyên", () => {
    const a = encrypt("240012345");
    const b = encrypt("240012345");
    expect(a).not.toBe(b);
    expect(isEncrypted(a)).toBe(true);
    expect(a).not.toContain("240012345");
    expect(decrypt(a)).toBe("240012345");
    expect(decrypt(encrypt("Dị ứng tôm, ăn nhạt 🍚"))).toBe("Dị ứng tôm, ăn nhạt 🍚");
    expect(decrypt("chữ trần cũ")).toBe("chữ trần cũ");
    // Người dùng gõ chuỗi trông như bản mã vẫn lưu và đọc lại đúng.
    expect(decrypt(encrypt("enc1:abc"))).toBe("enc1:abc");
  });

  it("bản mã bị sửa thì báo lỗi; băm tra cứu cố định và không lộ PID", () => {
    const c = encrypt("1980-05-20");
    const flipped = c.slice(0, -2) + (c.at(-2) === "A" ? "B" : "A") + c.at(-1);
    expect(() => decrypt(flipped)).toThrow();
    expect(blindIndex("240012345")).toBe(blindIndex("240012345"));
    expect(blindIndex("240012345")).not.toBe(blindIndex("240012346"));
    expect(blindIndex("240012345")).not.toContain("240012345");
  });
});

describe("lưu bản mã trong DB", () => {
  it("PID, họ tên, ngày sinh, mã đặt món lưu bản mã; đọc qua app ra chữ trần; tìm theo PID vẫn chạy", async () => {
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { dischargedAt: now } });
    const { admissionId, verifyCode } = await admitPatient(db, { roomId: fx.rooms.room501.id, label: "Bệnh nhân C", ...P(7), dietCode: "BT", now });
    expect(verifyCode).toBe("0007");

    const stored = await raw.admission.findUniqueOrThrow({ where: { id: admissionId } });
    for (const v of [stored.pid, stored.fullName, stored.birthDate, stored.verifyCode]) expect(isEncrypted(v)).toBe(true);
    expect(stored.pidHash).toBe(blindIndex("100000007"));

    const read = await db.admission.findUniqueOrThrow({ where: { id: admissionId } });
    expect([read.pid, read.fullName, read.birthDate, read.verifyCode]).toEqual(["100000007", "Nguyễn Văn Thử", "1980-05-20", "0007"]);
    // Đọc lồng qua include cũng giải mã.
    const room = await db.room.findUniqueOrThrow({ where: { id: fx.rooms.room501.id }, include: { admissions: { where: { id: admissionId } } } });
    expect(room.admissions[0].pid).toBe("100000007");

    expect((await searchPatients(db, "100000"))[0]).toMatchObject({ pid: "100000007", fullName: "Nguyễn Văn Thử", birthDate: "1980-05-20", roomCode: "501" });
    // Cùng PID đang nằm viện thì không nhận lần nữa (index duy nhất trên pid_hash).
    await expectCode(admitPatient(db, { roomId: fx.rooms.room502.id, label: "Bệnh nhân D", ...P(7), dietCode: "BT", now }), "PATIENT_ADMITTED");
  });

  it("tìm theo trường mật bằng chữ trần thì báo lỗi thay vì trả rỗng", async () => {
    await expect(db.admission.findFirst({ where: { pid: "100000007" } })).rejects.toThrow(/pidHash/);
    await expect(db.orderLine.findMany({ where: { note: { contains: "tôm" } } })).rejects.toThrow(/mã hóa/);
  });

  it("ghi chú món, ghi chú trong lịch sử phiếu, chữ ký lưu bản mã", async () => {
    const saved = await saveOrder(db, {
      admissionId: fx.admissions.a.id,
      serviceDate: DAY,
      meal: "TRUA",
      expectedVersion: null,
      patient: { dishId: fx.dishes.com.id, note: "Dị ứng tôm" },
      guests: [{ dishId: fx.dishes.com.id, quantity: 1, tags: [], note: "Người nhà ăn chay" }],
      signature: SIG,
      actor: { channel: "QR" },
      now,
    });
    const lines = await raw.orderLine.findMany({ where: { orderId: saved.orderId } });
    expect(lines.every((l) => isEncrypted(l.note))).toBe(true);
    const ev = await raw.orderEvent.findFirstOrThrow({ where: { orderId: saved.orderId } });
    expect(isEncrypted(ev.signature)).toBe(true);
    expect(JSON.stringify(ev.after)).not.toContain("Dị ứng tôm");

    const order = await db.mealOrder.findUniqueOrThrow({ where: { id: saved.orderId }, include: { lines: true, events: true } });
    expect(order.lines.map((l) => l.note).sort()).toEqual(["Dị ứng tôm", "Người nhà ăn chay"]);
    expect(order.events[0].signature).toBe(SIG.path);
    expect(JSON.stringify(order.events[0].after)).toContain("Dị ứng tôm");
  });
});

describe("mã hóa dữ liệu cũ (npm run db:encrypt)", () => {
  it("mã hóa chữ trần, điền pid_hash, chạy lại không đổi gì; lịch sử phiếu vẫn chặn sửa ngoài lệnh này", async () => {
    const adm = fx.admissions.a.id;
    await raw.admission.update({ where: { id: adm }, data: { pid: "100000001", birthDate: "1970-01-02" } });
    const o = await raw.mealOrder.create({ data: { admissionId: adm, roomId: fx.rooms.room501.id, serviceDate: new Date(`${DAY}T00:00:00Z`), meal: "TOI", deliveryNote: "Ngủ" } });
    await raw.orderLine.create({ data: { orderId: o.id, kind: "PATIENT", dishId: fx.dishes.com.id, quantity: 1, note: "Ít cơm" } });
    await raw.orderEvent.create({ data: { orderId: o.id, action: "CREATE", channel: "QR", signature: "M1,1 L2,2", after: { lines: [{ note: "Ít cơm" }] } } });

    const first = await encryptExisting(raw);
    expect(first).toMatchObject({ Admission: 1, OrderLine: 1, MealOrder: 1, OrderEvent: 1 });
    const a = await raw.admission.findUniqueOrThrow({ where: { id: adm } });
    expect(isEncrypted(a.pid) && isEncrypted(a.birthDate) && isEncrypted(a.verifyCode)).toBe(true);
    expect(a.pidHash).toBe(blindIndex("100000001"));
    const ev = await raw.orderEvent.findFirstOrThrow({ where: { orderId: o.id } });
    expect(isEncrypted(ev.signature)).toBe(true);
    expect(JSON.stringify(ev.after)).not.toContain("Ít cơm");

    expect(Object.values(await encryptExisting(raw)).every((n) => n === 0)).toBe(true);
    const back = await db.mealOrder.findUniqueOrThrow({ where: { id: o.id }, include: { lines: true, admission: true } });
    expect([back.deliveryNote, back.lines[0].note, back.admission.pid, back.admission.verifyCode]).toEqual(["Ngủ", "Ít cơm", "100000001", "1234"]);

    await expect(raw.orderEvent.update({ where: { id: ev.id }, data: { reason: "sửa lén" } })).rejects.toThrow(/append-only/);
  });
});
