import ExcelJS from "exceljs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  addMenuItem,
  buildMenuTemplate,
  copyWeek,
  createDish,
  getWeekMenu,
  importMenu,
  parseMenuWorkbook,
  planMenuImport,
  removeMenuItem,
} from "@/server/menu";
import { saveOrder } from "@/server/orders";
import { toServiceDate } from "@/server/time";
import { BEFORE_ALL_CUTOFFS, DAY, NEXT_DAY, db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
const now = BEFORE_ALL_CUTOFFS; // 17:00 ngày 30/11: các bữa 30/11 đã chốt, 1/12 còn mở
const MONDAY = "2026-11-30";

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

async function slot(date: string, meal: "SANG" | "TRUA" | "TOI") {
  const items = await db.menuItem.findMany({
    where: { serviceDate: toServiceDate(date), meal },
    include: { dish: true },
  });
  return items.map((i) => i.dish.name).sort();
}

async function xlsx(rows: (string | Date | null)[][]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Thuc don");
  for (const r of rows) ws.addRow(r);
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as unknown as ArrayLike<number>).buffer;
}

describe("thực đơn tuần", () => {
  it("liệt kê món, số phiếu đã chọn và bữa đã chốt", async () => {
    await saveOrder(db, {
      admissionId: fx.admissions.a.id,
      serviceDate: DAY,
      meal: "SANG",
      expectedVersion: null,
      patient: { dishId: fx.dishes.chao.id },
      actor: { channel: "QR" },
      now,
    });
    const menu = await getWeekMenu(db, { monday: MONDAY, now });
    expect(menu.days).toHaveLength(7);
    expect(menu.days[0].meals.every((m) => m.locked)).toBe(true);
    const tue = menu.days[1];
    expect(tue.date).toBe(DAY);
    expect(tue.meals.every((m) => !m.locked)).toBe(true);
    const sang = tue.meals.find((m) => m.meal === "SANG")!;
    expect(sang.dishes.map((d) => [d.name, d.orders]).sort()).toEqual([
      ["Cháo", 1],
      ["Phở", 0],
    ]);
  });

  it("thêm món hai lần không tạo trùng; bữa đã chốt thì khóa", async () => {
    await addMenuItem(db, { serviceDate: DAY, meal: "TRUA", dishId: fx.dishes.banhmi.id, now });
    await addMenuItem(db, { serviceDate: DAY, meal: "TRUA", dishId: fx.dishes.banhmi.id, now });
    expect(await slot(DAY, "TRUA")).toEqual(["Bánh mì", "Canh rau", "Thịt kho"]);
    await expectCode(addMenuItem(db, { serviceDate: MONDAY, meal: "TOI", dishId: fx.dishes.thit.id, now }), "MENU_LOCKED");
    // Suất cơm là lựa chọn của bữa, không phải một món để thêm vào suất cơm.
    await expectCode(addMenuItem(db, { serviceDate: DAY, meal: "TOI", dishId: fx.dishes.com.id, now }), "DISH_NOT_FOUND");
  });

  it("bỏ món đang có phiếu chọn: vẫn bỏ, phiếu được đánh dấu chọn lại và ghi lịch sử", async () => {
    const o = await saveOrder(db, {
      admissionId: fx.admissions.a.id,
      serviceDate: DAY,
      meal: "SANG",
      expectedVersion: null,
      patient: { dishId: fx.dishes.pho.id },
      actor: { channel: "QR" },
      now,
    });
    const r = await removeMenuItem(db, { serviceDate: DAY, meal: "SANG", dishId: fx.dishes.pho.id, now, actorId: 9 });
    expect(r.flagged).toEqual([o.orderId]);
    expect(await slot(DAY, "SANG")).toEqual(["Cháo"]);
    expect((await db.mealOrder.findUniqueOrThrow({ where: { id: o.orderId } })).needsReview).toBe(true);
    const ev = await db.orderEvent.findFirstOrThrow({ where: { orderId: o.orderId, action: "FLAG_MENU_CHANGE" } });
    expect(ev).toMatchObject({ actorId: 9, reason: 'Bếp bỏ món "Phở" khỏi thực đơn' });
  });

  it("chép tuần trước sang đúng thứ, không trùng, bỏ qua bữa đã chốt", async () => {
    const next = "2026-12-07";
    const r1 = await copyWeek(db, { fromMonday: MONDAY, toMonday: next, now });
    expect(r1).toEqual({ added: 12, skippedLocked: 0 });
    expect(await slot("2026-12-08", "SANG")).toEqual(["Cháo", "Phở"]);
    expect(await slot("2026-12-09", "TOI")).toEqual(["Canh rau", "Thịt kho"]);
    const r2 = await copyWeek(db, { fromMonday: MONDAY, toMonday: next, now });
    expect(r2.added).toBe(0);

    // Chép vào chính tuần đang chạy: thứ Hai 23/11 sang 30/11 đã chốt nên bỏ qua; thứ Ba 24/11 sang 1/12 còn mở.
    await db.menuItem.create({ data: { serviceDate: toServiceDate("2026-11-24"), meal: "SANG", dishId: fx.dishes.banhmi.id } });
    await db.menuItem.create({ data: { serviceDate: toServiceDate("2026-11-23"), meal: "SANG", dishId: fx.dishes.banhmi.id } });
    const r3 = await copyWeek(db, { fromMonday: "2026-11-23", toMonday: MONDAY, now });
    expect(r3).toEqual({ added: 1, skippedLocked: 1 });
    expect(await slot(DAY, "SANG")).toEqual(["Bánh mì", "Cháo", "Phở"]);
  });

  it("tạo món trùng tên (khác hoa thường, khoảng trắng) bị từ chối", async () => {
    await expectCode(createDish(db, { name: "  phở ", category: "pho" }), "DISH_EXISTS");
    const d = await createDish(db, { name: "Bún bò", category: "bun" });
    expect(d.name).toBe("Bún bò");
  });
});

describe("nhập thực đơn từ Excel", () => {
  it("đọc ô ngày, chữ ngày/tháng/năm, bữa có dấu hoặc không; bỏ dòng chưa có món", async () => {
    const data = await xlsx([
      ["Thực đơn tuần"],
      ["Ngày", "Bữa", "Món"],
      [new Date("2026-12-02T00:00:00Z"), "Sáng", "Phở"],
      ["02/12/2026", "trua", " Cơm "],
      ["2/12/2026", "Bữa tối", "Cháo"],
      ["03/12/2026", "Tối", ""],
      ["31/02/2026", "Sáng", "Phở"],
      ["04/12/2026", "Khuya", "Phở"],
    ]);
    const { rows, errors } = await parseMenuWorkbook(data);
    expect(rows.map((r) => [r.row, r.serviceDate, r.meal, r.dishName])).toEqual([
      [3, NEXT_DAY, "SANG", "Phở"],
      [4, NEXT_DAY, "TRUA", "Cơm"],
      [5, NEXT_DAY, "TOI", "Cháo"],
    ]);
    expect(errors.map((e) => e.row)).toEqual([7, 8]);
  });

  it("file không phải Excel hoặc thiếu cột thì báo lỗi", async () => {
    const bad = await parseMenuWorkbook(new TextEncoder().encode("khong phai excel").buffer);
    expect(bad.errors).toHaveLength(1);
    const noHeader = await parseMenuWorkbook(await xlsx([["Ngày", "Món"], ["02/12/2026", "Phở"]]));
    expect(noHeader.errors[0].message).toMatch(/tiêu đề/);
  });

  it("đọc được kiểu mỗi hàng một ngày, cột Sáng/Trưa/Tối, món cách nhau bằng dấu chấm phẩy", async () => {
    const { rows, errors } = await parseMenuWorkbook(
      await xlsx([
        ["Ngày", "Sáng", "Trưa", "Tối"],
        ["02/12/2026", "Cháo; Phở", "Cơm", ""],
        ["03/12/2026", "", "", ""],
      ]),
    );
    expect(errors).toEqual([]);
    expect(rows.map((r) => `${r.meal}:${r.dishName}`)).toEqual(["SANG:Cháo", "SANG:Phở", "TRUA:Cơm"]);
    expect(rows.every((r) => r.serviceDate === NEXT_DAY)).toBe(true);
  });

  it("món chưa có trong danh mục được đánh dấu món mới ở đúng ô, đăng thì thêm vào danh mục", async () => {
    const { rows } = await parseMenuWorkbook(
      await xlsx([
        ["Ngày", "Bữa", "Món"],
        ["02/12/2026", "Trưa", "Thịt kho"],
        ["02/12/2026", "Trưa", "Bún chả"],
        ["02/12/2026", "Tối", "bún chả "],
      ]),
    );
    const plan = await planMenuImport(db, { rows, now });
    expect(plan.errors).toEqual([]);
    expect(plan.newDishes).toBe(1);
    const trua = plan.slots.find((s) => s.meal === "TRUA")!;
    expect(trua.dishes.map((d) => [d.name, !!d.unknown])).toEqual([
      ["Thịt kho", false],
      ["Bún chả", true],
    ]);
    const r = await importMenu(db, { rows, now });
    expect(r.newDishes).toBe(1);
    expect(await db.dish.findUniqueOrThrow({ where: { name: "Bún chả" } })).toMatchObject({ category: "bun", diets: [] });
    expect(await slot(NEXT_DAY, "TRUA")).toEqual(["Bún chả", "Thịt kho"]);
    expect(await slot(NEXT_DAY, "TOI")).toEqual(["Bún chả"]);
  });

  it("bữa có trong file được thay đúng bằng danh sách trong file, bữa khác giữ nguyên", async () => {
    const { rows } = await parseMenuWorkbook(
      await xlsx([
        ["Ngày", "Bữa", "Món"],
        ["01/12/2026", "Sáng", "phở"],
        ["01/12/2026", "Sáng", "Bánh mì"],
      ]),
    );
    const r = await importMenu(db, { rows, now });
    expect(r).toEqual({ slots: 1, added: 1, removed: 1, flagged: 0, newDishes: 0, created: [] });
    expect(await slot(DAY, "SANG")).toEqual(["Bánh mì", "Phở"]);
    expect(await slot(DAY, "TOI")).toEqual(["Canh rau", "Thịt kho"]);
  });

  it("một dòng lỗi thì không áp dụng dòng nào", async () => {
    const { rows } = await parseMenuWorkbook(
      await xlsx([
        ["Ngày", "Bữa", "Món"],
        ["01/12/2026", "Trưa", "Bánh mì"],
        ["02/12/2026", "Trưa", "Cơm"],
        ["30/11/2026", "Tối", "Thịt kho"],
      ]),
    );
    // Dòng 3 ghi cả suất cơm thay vì món trong suất cơm; dòng 4 đổi bữa đã chốt.
    const err = await expectCode(importMenu(db, { rows, now }), "IMPORT_INVALID");
    const errors = (err.details as { errors: { row: number }[] }).errors;
    expect(errors.map((e) => e.row)).toEqual([3, 4]);
    expect(await slot(DAY, "TRUA")).toEqual(["Canh rau", "Thịt kho"]);
  });

  it("xem trước cho biết món mới, món bị bỏ, số phiếu phải chọn lại, bữa quá số món; chưa ghi gì", async () => {
    const o = await saveOrder(db, {
      admissionId: fx.admissions.a.id,
      serviceDate: DAY,
      meal: "SANG",
      expectedVersion: null,
      patient: { dishId: fx.dishes.chao.id },
      actor: { channel: "QR" },
      now,
    });
    const { rows } = await parseMenuWorkbook(
      await xlsx([
        ["Ngày", "Bữa", "Món"],
        ["01/12/2026", "Sáng", "Phở"],
        ["01/12/2026", "Sáng", "Bánh mì"],
        ["01/12/2026", "Sáng", "Thịt kho"],
        ["01/12/2026", "Sáng", "Cháo "],
      ]),
    );
    const plan = await planMenuImport(db, { rows: rows.filter((r) => r.dishName !== "Cháo"), now });
    expect(plan.errors).toEqual([]);
    expect(plan.added).toBe(2);
    expect(plan.removed).toBe(1);
    expect(plan.affectedOrders).toBe(1);
    expect(plan.slots[0]).toMatchObject({ meal: "SANG", overLimit: false, removed: [{ name: "Cháo", orders: [o.orderId] }] });
    expect(await slot(DAY, "SANG")).toEqual(["Cháo", "Phở"]);

    const four = await planMenuImport(db, { rows, now });
    expect(four.slots.find((x) => x.meal === "SANG")?.overLimit).toBe(true);

    const r = await importMenu(db, { rows: rows.filter((r) => r.dishName !== "Cháo"), now });
    expect(r.flagged).toBe(1);
    expect(await slot(DAY, "SANG")).toEqual(["Bánh mì", "Phở", "Thịt kho"]);
    expect((await db.mealOrder.findUniqueOrThrow({ where: { id: o.orderId } })).needsReview).toBe(true);
  });

  it("file mẫu đọc lại ra đúng thực đơn đang có", async () => {
    const template = await buildMenuTemplate(db, MONDAY);
    const { rows, errors } = await parseMenuWorkbook(template.buffer);
    expect(errors).toEqual([]);
    const fromFile = rows.map((r) => `${r.serviceDate} ${r.meal} ${r.dishName}`).sort();
    const items = await db.menuItem.findMany({ include: { dish: true } });
    const inDb = items.map((i) => `${i.serviceDate.toISOString().slice(0, 10)} ${i.meal} ${i.dish.name}`).sort();
    expect(fromFile).toEqual(inDb);

    // Nhập lại nguyên file mẫu khi tuần đã có bữa chốt: không lỗi, không đổi gì.
    const plan = await planMenuImport(db, { rows, now });
    expect(plan.errors).toEqual([]);
    expect([plan.added, plan.removed]).toEqual([0, 0]);
  });
});
