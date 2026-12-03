import ExcelJS from "exceljs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { mealOptions, standsAt } from "@/server/options";
import { saveOrder } from "@/server/orders";
import { patientDay } from "@/server/patient";
import { kitchenBoard, wardMeals } from "@/server/rounds";
import { createDish, importMenu, parseMenuWorkbook, updateDish } from "@/server/menu";
import { toServiceDate } from "@/server/time";
import { BEFORE_ALL_CUTOFFS, DAY, NEXT_DAY, db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const now = BEFORE_ALL_CUTOFFS;

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

/** Khoa ở cữ với một người bệnh, suất cơm ở cữ có thành phần riêng cho trưa ngày DAY. */
async function oCuWard() {
  const dep = await db.department.create({ data: { name: "Nội trú sản", floor: 5, menuTrack: "O_CU" } });
  const room = await db.room.create({ data: { code: "PH5B.01", departmentId: dep.id, qrToken: "token-5b01" } });
  const adm = await db.admission.create({ data: { roomId: room.id, label: "Bệnh nhân C", dietCode: "BT", verifyCode: "1111" } });
  const tray = await db.dish.create({ data: { name: "Suất cơm ở cữ", category: "Suất cơm", mamTrack: "O_CU" } });
  const soup = await db.dish.create({ data: { name: "Canh rau ngót nấu thịt", category: "canh" } });
  await db.menuItem.create({ data: { serviceDate: toServiceDate(DAY), meal: "TRUA", track: "O_CU", dishId: soup.id } });
  return { adm, tray };
}

describe("lựa chọn của bữa", () => {
  it("sáng chọn 1 món; trưa là suất cơm gồm các món của ngày; tối thêm món gọi thay suất cơm", async () => {
    const m = await mealOptions(db, { date: DAY, track: "CHUNG" });
    expect(m.get("SANG")!.map((o) => [o.name, o.kind])).toEqual([
      ["Cháo", "MON"],
      ["Phở", "MON"],
    ]);
    expect(m.get("TRUA")).toMatchObject([{ name: "Cơm", kind: "MAM", components: ["Thịt kho", "Canh rau"], standing: false }]);
    expect(m.get("TOI")!.map((o) => [o.name, o.kind, o.standing])).toEqual([
      ["Cơm", "MAM", false],
      ["Cháo", "MON", true],
    ]);
  });

  it("bữa bếp chưa đăng thì không có lựa chọn nào, kể cả món thường trực", async () => {
    const m = await mealOptions(db, { date: "2026-12-05", track: "CHUNG" });
    expect([...m.values()].every((x) => x.length === 0)).toBe(true);
  });

  it("người bệnh khoa ở cữ đặt suất cơm ở cữ; suất khách vẫn theo thực đơn chung", async () => {
    const { adm, tray } = await oCuWard();
    const day = await patientDay(db, { admissionId: adm.id, dietCode: "BT", date: DAY, now });
    const trua = day.find((x) => x.meal === "TRUA")!;
    expect(trua.dishes).toMatchObject([{ name: "Suất cơm ở cữ", kind: "MAM", components: ["Canh rau ngót nấu thịt"] }]);
    expect(trua.guestDishes.map((d) => d.name)).toEqual(["Cơm"]);
    // Bữa tối chưa có thực đơn ở cữ thì chưa đặt được.
    expect(day.find((x) => x.meal === "TOI")!.dishes).toEqual([]);

    await saveOrder(db, {
      admissionId: adm.id, serviceDate: DAY, meal: "TRUA", expectedVersion: null,
      patient: { dishId: tray.id }, guests: [{ dishId: fx.dishes.com.id, quantity: 1 }], actor: { channel: "QR" }, now,
    });
    // Suất cơm chung không phải lựa chọn của người bệnh ở cữ; suất cơm ở cữ không đặt cho khách.
    await expectCode(
      saveOrder(db, { admissionId: adm.id, serviceDate: NEXT_DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, actor: { channel: "QR" }, now }),
      "DISH_NOT_ON_MENU",
    );
    await expectCode(
      saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TRUA", expectedVersion: null, patient: { dishId: fx.dishes.com.id }, guests: [{ dishId: tray.id, quantity: 1 }], actor: { channel: "QR" }, now }),
      "DISH_NOT_ON_MENU",
    );
  });
});

describe("lựa chọn trong suất cơm và giá suất khách", () => {
  it("gạo lứt, sữa chua chỉ lưu khi chọn suất cơm; bếp thấy tổng từng lựa chọn", async () => {
    const a = fx.admissions.a.id;
    const b = fx.admissions.b.id;
    await saveOrder(db, { admissionId: a, serviceDate: DAY, meal: "TOI", expectedVersion: null, patient: { dishId: fx.dishes.com.id, choices: ["GAO_LUT", "SUA_CHUA"] }, actor: { channel: "QR" }, now });
    await saveOrder(db, { admissionId: b, serviceDate: DAY, meal: "TOI", expectedVersion: null, patient: { dishId: fx.dishes.com.id, choices: ["GAO_LUT"] }, actor: { channel: "QR" }, now });
    const line = await db.orderLine.findFirstOrThrow({ where: { order: { admissionId: a }, kind: "PATIENT" } });
    expect(line.choices).toEqual(["GAO_LUT", "SUA_CHUA"]);

    const board = await kitchenBoard(db, { date: DAY, meal: "TOI", now });
    expect(board.choices).toEqual([
      { code: "GAO_LUT", label: "Gạo lứt", instead: "Cơm trắng", count: 2 },
      { code: "SUA_CHUA", label: "Sữa chua", instead: "Hoa quả", count: 1 },
    ]);
    // Bảng Tổng theo món ghi đổi trong suất thành ghi chú của từng phòng.
    expect(board.dishes.flatMap((d) => d.rooms.map((r) => r.items))).toEqual(
      expect.arrayContaining([
        expect.arrayContaining(["Gạo lứt thay cơm trắng", "Sữa chua thay hoa quả"]),
        expect.arrayContaining(["Gạo lứt thay cơm trắng"]),
      ]),
    );

    // Gọi cháo thay suất cơm thì bỏ lựa chọn trong suất cơm.
    const o = await db.mealOrder.findFirstOrThrow({ where: { admissionId: b, meal: "TOI" } });
    await saveOrder(db, { admissionId: b, serviceDate: DAY, meal: "TOI", expectedVersion: o.version, patient: { dishId: fx.dishes.chao.id, choices: ["GAO_LUT"] }, actor: { channel: "QR" }, now });
    expect((await db.orderLine.findFirstOrThrow({ where: { orderId: o.id, kind: "PATIENT" } })).choices).toEqual([]);

    await expectCode(
      saveOrder(db, { admissionId: b, serviceDate: NEXT_DAY, meal: "TOI", expectedVersion: null, patient: { dishId: fx.dishes.com.id, choices: ["BANH_FLAN"] }, actor: { channel: "QR" }, now }),
      "INVALID_TAG",
    );
  });

  it("suất khách tính theo giá của bữa, không theo món", async () => {
    await db.mealCutoff.update({ where: { meal: "TOI" }, data: { guestPrice: 120000 } });
    await saveOrder(db, {
      admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "TOI", expectedVersion: null,
      patient: { dishId: fx.dishes.com.id },
      guests: [{ dishId: fx.dishes.com.id, quantity: 2 }, { dishId: fx.dishes.chao.id, quantity: 1 }],
      actor: { channel: "QR" }, now,
    });
    const day = await patientDay(db, { admissionId: fx.admissions.a.id, dietCode: "BT", date: DAY, now });
    const toi = day.find((x) => x.meal === "TOI")!;
    expect(toi.guestPrice).toBe(120000);
    expect(toi.order!.guestTotal).toBe(360000);
  });
});

describe("file thực đơn dạng lưới của viện", () => {
  it("đọc ngày theo cột, bữa ở cột đầu, trang ở cữ; bỏ dòng hướng dẫn và báo bữa phụ", async () => {
    const wb = new ExcelJS.Workbook();
    for (const [name, title] of [
      ["Benh nhan", "THỰC ĐƠN BỆNH NHÂN"],
      ["O cu", "THỰC ĐƠN Ở CỮ AN NHIÊN"],
    ]) {
      const ws = wb.addWorksheet(name);
      ws.addRow([title]);
      ws.addRow(["Ngày", new Date("2026-12-01T00:00:00Z"), new Date("2026-12-02T00:00:00Z")]);
      ws.addRow(["Bữa sáng", "Chọn 1 trong 2 món", "Chọn 1 trong 2 món"]);
      ws.addRow([null, "Phở bò", "Bún cá"]);
      ws.addRow([null, "Cháo sườn", "Phở gà"]);
      ws.addRow(["Bữa trưa", "Heo quay", "Gà nướng"]);
      ws.addRow([null, "Canh rau nấu thịt", "Canh rau nấu thịt"]);
      ws.addRow(["Bữa phụ", "Chè hạt sen", "Sữa hạt"]);
      ws.addRow(["Bữa sáng mặc định có cháo thịt lợn và ngũ cốc, gọi thêm nếu cần"]);
    }
    const buf = await wb.xlsx.writeBuffer();
    const { rows, errors, skipped } = await parseMenuWorkbook(new Uint8Array(buf as unknown as ArrayLike<number>).buffer);
    expect(errors).toEqual([]);
    const key = (r: (typeof rows)[number]) => `${r.track} ${r.serviceDate} ${r.meal} ${r.dishName}`;
    expect(rows.filter((r) => r.track === "CHUNG").map(key)).toEqual([
      "CHUNG 2026-12-01 SANG Phở bò",
      "CHUNG 2026-12-02 SANG Bún cá",
      "CHUNG 2026-12-01 SANG Cháo sườn",
      "CHUNG 2026-12-02 SANG Phở gà",
      "CHUNG 2026-12-01 TRUA Heo quay",
      "CHUNG 2026-12-02 TRUA Gà nướng",
      "CHUNG 2026-12-01 TRUA Canh rau nấu thịt",
      "CHUNG 2026-12-02 TRUA Canh rau nấu thịt",
    ]);
    expect(rows.filter((r) => r.track === "O_CU")).toHaveLength(8);
    expect(skipped).toEqual([
      'Trang "Benh nhan": Bỏ qua "Bữa phụ": hệ thống chưa có bữa này',
      'Trang "O cu": Bỏ qua "Bữa phụ": hệ thống chưa có bữa này',
    ]);
  });
});

describe("cháo buổi sáng", () => {
  const ALL = ["SANG", "TRUA", "TOI"] as const;
  const dish = (name: string, category = "chao") => db.dish.create({ data: { name, category, standingMeals: [...ALL] } });

  it("món luôn có buổi sáng chỉ có cháo thịt lợn; trưa, tối và cháo của thực đơn ngày không đổi", async () => {
    const [pork, , wrongGroup] = await Promise.all([dish("Cháo thịt lợn"), dish("Cháo bò"), dish("Cháo tôm", "khac"), dish("Ngũ cốc", "ngucoc")]);
    const m = await mealOptions(db, { date: DAY, track: "CHUNG" });
    const standing = (meal: "SANG" | "TOI") => m.get(meal)!.filter((o) => o.standing).map((o) => o.name);
    expect(standing("SANG").sort()).toEqual(["Cháo thịt lợn", "Ngũ cốc"]);
    expect(standing("TOI")).toEqual(expect.arrayContaining(["Cháo bò", "Cháo thịt lợn", "Cháo tôm"]));
    expect(m.get("SANG")!.filter((o) => !o.standing).map((o) => o.name)).toEqual(["Cháo", "Phở"]);
    // Gửi thẳng lên máy chủ cũng bị chặn, kể cả suất khách.
    const save = (dishId: number, guest?: number) =>
      saveOrder(db, { admissionId: fx.admissions.a.id, serviceDate: DAY, meal: "SANG", expectedVersion: null, patient: { dishId }, guests: guest ? [{ dishId: guest, quantity: 1 }] : [], actor: { channel: "NURSE" }, now });
    await expectCode(save(wrongGroup.id), "DISH_NOT_ON_MENU");
    await expectCode(save(pork.id, wrongGroup.id), "DISH_NOT_ON_MENU");
    await save(pork.id);
  });

  it("bếp lưu cháo khác là món luôn có buổi sáng thì báo lỗi", async () => {
    await expectCode(createDish(db, { name: "Cháo cá", category: "chao", standingMeals: ["SANG", "TOI"] }), "STANDING_NOT_ALLOWED");
    const d = await createDish(db, { name: "Cháo cá", category: "chao", standingMeals: ["TOI"] });
    await expectCode(updateDish(db, d.id, { name: "Cháo cá", category: "chao", standingMeals: ["SANG"] }), "STANDING_NOT_ALLOWED");
    expect(standsAt({ name: " CHÁO  thịt lợn", category: "chao", standingMeals: ["SANG"] }, "SANG")).toBe(true);
  });
});

describe("người bệnh, điều dưỡng, phục vụ phòng thấy cùng một thực đơn", () => {
  it("cháo bếp đăng từ Excel buổi sáng vẫn có; ba nơi cùng món, cùng thứ tự, cả khoa ở cữ", async () => {
    const all = ["SANG", "TRUA", "TOI"] as const;
    await Promise.all([["Cháo thịt lợn", "chao"], ["Cháo bò", "chao"], ["Mỳ Ý", "bun"]].map(([name, category]) => db.dish.create({ data: { name, category, standingMeals: [...all], diets: name === "Mỳ Ý" ? ["GM"] : [] } })));
    const { adm } = await oCuWard();
    await importMenu(db, { rows: (["CHUNG", "O_CU"] as const).map((track, i) => ({ row: i + 1, serviceDate: DAY, meal: "SANG" as const, track, dishName: "Cháo sườn" })), now });

    for (const [admissionId, track] of [[fx.admissions.a.id, "CHUNG"], [adm.id, "O_CU"]] as const) {
      const a = await db.admission.findUniqueOrThrow({ where: { id: admissionId }, include: { room: true } });
      const [patient, pvp, nurse] = await Promise.all([
        patientDay(db, { admissionId, dietCode: a.dietCode, date: DAY, now }),
        wardMeals(db, { departmentId: a.room.departmentId, date: DAY, now }),
        mealOptions(db, { date: DAY, track }),
      ]);
      for (const meal of all) {
        const names = nurse.get(meal)!.map((o) => o.name);
        expect(patient.find((m) => m.meal === meal)!.dishes.map((d) => d.name)).toEqual(names);
        expect(pvp.slots.find((s) => s.meal === meal)!.dishes.map((d) => d.name)).toEqual(names);
      }
      const sang = nurse.get("SANG")!.map((o) => o.name);
      expect(sang).toEqual(expect.arrayContaining(["Cháo sườn", "Cháo thịt lợn", "Mỳ Ý"]));
      expect(sang).not.toContain("Cháo bò");
    }
    // Món không hợp chế độ ăn không bị giấu khỏi người bệnh, chỉ không chọn được.
    const mine = await patientDay(db, { admissionId: fx.admissions.a.id, dietCode: "BT", date: DAY, now });
    expect(mine[0].dishes.find((d) => d.name === "Mỳ Ý")).toMatchObject({ unfit: true });
    expect(mine.find((m) => m.meal === "TOI")!.dishes.map((d) => d.name)).toContain("Cháo bò");
  });
});
