// Thực đơn tuần của bếp: danh mục món, thêm hoặc bỏ món theo bữa, chép tuần trước, nhập từ Excel.
// Quy tắc:
//  - Bữa đã qua giờ chốt thì thực đơn bị khóa (bếp đang nấu theo phiếu đã chốt).
//  - Không bỏ được món đang có phiếu chọn; phải đổi phiếu trước để không phiếu nào trỏ vào món đã rút.
//  - Nhập Excel là tất cả hoặc không gì cả: một dòng lỗi thì không áp dụng dòng nào.

import ExcelJS from "exceljs";
import { Prisma, type Meal, type MealCutoff, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { OrderError } from "./errors";
import { addDays, formatServiceDate, isPastCutoff, labelDay, toServiceDate, weekDays } from "./time";

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

export const MEALS: { meal: Meal; label: string }[] = [
  { meal: "SANG", label: "Sáng" },
  { meal: "TRUA", label: "Trưa" },
  { meal: "TOI", label: "Tối" },
];
const MEAL_LABEL: Record<Meal, string> = { SANG: "Sáng", TRUA: "Trưa", TOI: "Tối" };

async function loadRules(tx: Tx | Db): Promise<Map<Meal, MealCutoff>> {
  return new Map((await tx.mealCutoff.findMany()).map((r) => [r.meal, r]));
}

function isSlotLocked(rules: Map<Meal, MealCutoff>, serviceDate: string, meal: Meal, now: Date): boolean {
  const rule = rules.get(meal);
  if (!rule) throw new OrderError("NO_CUTOFF_CONFIG", `Chưa cấu hình giờ chốt cho bữa ${meal}`);
  return isPastCutoff(toServiceDate(serviceDate), rule, now);
}

function assertSlotOpen(rules: Map<Meal, MealCutoff>, serviceDate: string, meal: Meal, now: Date) {
  if (isSlotLocked(rules, serviceDate, meal, now)) {
    throw new OrderError(
      "MENU_LOCKED",
      `Bữa ${MEAL_LABEL[meal].toLowerCase()} ${labelDay(serviceDate)} đã qua giờ chốt, không sửa thực đơn được nữa`,
    );
  }
}

/** Số phiếu đang mở đã chọn món này trong bữa này (cả suất bệnh nhân lẫn suất khách). */
async function ordersUsingDish(tx: Tx | Db, serviceDate: string, meal: Meal, dishId: number): Promise<number> {
  const rows = await tx.mealOrder.findMany({
    where: { serviceDate: toServiceDate(serviceDate), meal, status: "OPEN", lines: { some: { dishId } } },
    select: { id: true },
  });
  return rows.length;
}

// ---------------------------------------------------------------- Danh mục món

const dishSchema = z.object({
  name: z.string().trim().min(2, "Tên món quá ngắn").max(80),
  category: z.string().trim().min(1, "Chưa chọn nhóm món").max(30),
  guestPrice: z.number().int().min(0).max(10_000_000),
});

export type DishInput = z.input<typeof dishSchema>;

/** Tên món chuẩn hóa để so khớp: bỏ khoảng trắng thừa, không phân biệt hoa thường. */
export function normalizeDishName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
}

export async function createDish(db: Db, raw: DishInput) {
  const input = dishSchema.parse(raw);
  const all = await db.dish.findMany({ select: { name: true } });
  if (all.some((d) => normalizeDishName(d.name) === normalizeDishName(input.name))) {
    throw new OrderError("DISH_EXISTS", `Đã có món "${input.name}"`);
  }
  return db.dish.create({ data: input });
}

export async function updateDish(db: Db, id: number, raw: DishInput) {
  const input = dishSchema.parse(raw);
  const all = await db.dish.findMany({ select: { id: true, name: true } });
  if (!all.some((d) => d.id === id)) throw new OrderError("DISH_NOT_FOUND", "Không tìm thấy món");
  if (all.some((d) => d.id !== id && normalizeDishName(d.name) === normalizeDishName(input.name))) {
    throw new OrderError("DISH_EXISTS", `Đã có món "${input.name}"`);
  }
  return db.dish.update({ where: { id }, data: input });
}

// ---------------------------------------------------------------- Thực đơn tuần

export type WeekMenu = {
  monday: string;
  days: {
    date: string;
    label: string;
    meals: {
      meal: Meal;
      label: string;
      locked: boolean;
      dishes: { dishId: number; name: string; category: string; orders: number }[];
    }[];
  }[];
};

export async function getWeekMenu(db: Db, params: { monday: string; now?: Date }): Promise<WeekMenu> {
  const now = params.now ?? new Date();
  const days = weekDays(params.monday);
  const from = toServiceDate(days[0]);
  const to = toServiceDate(days[6]);
  const [rules, items, lines] = await Promise.all([
    loadRules(db),
    db.menuItem.findMany({
      where: { serviceDate: { gte: from, lte: to } },
      include: { dish: true },
      orderBy: [{ dish: { category: "asc" } }, { dish: { name: "asc" } }],
    }),
    db.orderLine.findMany({
      where: { order: { serviceDate: { gte: from, lte: to }, status: "OPEN" } },
      select: { orderId: true, dishId: true, order: { select: { serviceDate: true, meal: true } } },
    }),
  ]);

  // Số phiếu (không phải số suất) chọn từng món trong từng bữa.
  const usage = new Map<string, Set<number>>();
  for (const l of lines) {
    const key = `${formatServiceDate(l.order.serviceDate)}|${l.order.meal}|${l.dishId}`;
    if (!usage.has(key)) usage.set(key, new Set());
    usage.get(key)!.add(l.orderId);
  }

  return {
    monday: params.monday,
    days: days.map((date) => ({
      date,
      label: labelDay(date),
      meals: MEALS.map(({ meal, label }) => ({
        meal,
        label,
        locked: isSlotLocked(rules, date, meal, now),
        dishes: items
          .filter((i) => i.meal === meal && formatServiceDate(i.serviceDate) === date)
          .map((i) => ({
            dishId: i.dishId,
            name: i.dish.name,
            category: i.dish.category,
            orders: usage.get(`${date}|${meal}|${i.dishId}`)?.size ?? 0,
          })),
      })),
    })),
  };
}

type SlotParams = { serviceDate: string; meal: Meal; dishId: number; now?: Date };

export async function addMenuItem(db: Db, params: SlotParams) {
  const now = params.now ?? new Date();
  assertSlotOpen(await loadRules(db), params.serviceDate, params.meal, now);
  const dish = await db.dish.findUnique({ where: { id: params.dishId } });
  if (!dish) throw new OrderError("DISH_NOT_FOUND", "Không tìm thấy món");
  await db.menuItem.createMany({
    data: [{ serviceDate: toServiceDate(params.serviceDate), meal: params.meal, dishId: params.dishId }],
    skipDuplicates: true,
  });
}

export async function removeMenuItem(db: Db, params: SlotParams) {
  const now = params.now ?? new Date();
  await db.$transaction(async (tx) => {
    assertSlotOpen(await loadRules(tx), params.serviceDate, params.meal, now);
    const inUse = await ordersUsingDish(tx, params.serviceDate, params.meal, params.dishId);
    if (inUse > 0) {
      throw new OrderError(
        "DISH_IN_USE",
        `Đã có ${inUse} phiếu chọn món này. Đổi các phiếu đó sang món khác trước khi bỏ món khỏi thực đơn.`,
        { orders: inUse },
      );
    }
    await tx.menuItem.deleteMany({
      where: { serviceDate: toServiceDate(params.serviceDate), meal: params.meal, dishId: params.dishId },
    });
  });
}

/**
 * Chép thực đơn tuần `fromMonday` sang tuần `toMonday`.
 * Chỉ thêm, không xóa món đã có. Bữa đã qua giờ chốt thì bỏ qua.
 */
export async function copyWeek(
  db: Db,
  params: { fromMonday: string; toMonday: string; now?: Date },
): Promise<{ added: number; skippedLocked: number }> {
  const now = params.now ?? new Date();
  const rules = await loadRules(db);
  const shift = Math.round(
    (toServiceDate(params.toMonday).getTime() - toServiceDate(params.fromMonday).getTime()) / 864e5,
  );
  const fromDays = weekDays(params.fromMonday);
  const source = await db.menuItem.findMany({
    where: { serviceDate: { gte: toServiceDate(fromDays[0]), lte: toServiceDate(fromDays[6]) } },
  });
  let skippedLocked = 0;
  const data: { serviceDate: Date; meal: Meal; dishId: number }[] = [];
  for (const item of source) {
    const target = addDays(formatServiceDate(item.serviceDate), shift);
    if (isSlotLocked(rules, target, item.meal, now)) {
      skippedLocked++;
      continue;
    }
    data.push({ serviceDate: toServiceDate(target), meal: item.meal, dishId: item.dishId });
  }
  const { count } = await db.menuItem.createMany({ data, skipDuplicates: true });
  return { added: count, skippedLocked };
}

// ---------------------------------------------------------------- Excel

export type MenuRow = { row: number; serviceDate: string; meal: Meal; dishName: string };
export type RowError = { row: number; message: string };

function stripAccents(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

function parseMeal(v: string): Meal | null {
  const s = stripAccents(v).replace(/^bua\s+/, "");
  if (s === "sang") return "SANG";
  if (s === "trua") return "TRUA";
  if (s === "toi") return "TOI";
  return null;
}

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("richText" in value) return value.richText.map((r) => r.text).join("");
    if ("text" in value) return String(value.text);
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    return "";
  }
  return String(value);
}

function parseDate(value: ExcelJS.CellValue): string | null {
  // Ô định dạng ngày: ExcelJS trả về Date lúc 00:00 UTC của ngày đó.
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  const s = cellText(value).trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    return validIso(iso) ? iso : null;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) {
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    return validIso(iso) ? iso : null;
  }
  return null;
}

function validIso(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/** Đọc file Excel thực đơn: trang đầu, có dòng tiêu đề Ngày | Bữa | Món, mỗi dòng một món. */
export async function parseMenuWorkbook(data: ArrayBuffer): Promise<{ rows: MenuRow[]; errors: RowError[] }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data);
  } catch {
    return { rows: [], errors: [{ row: 0, message: "Không đọc được file. Hãy dùng file .xlsx (Excel), ví dụ file mẫu tải ở trang này." }] };
  }
  const ws = wb.worksheets[0];
  if (!ws) return { rows: [], errors: [{ row: 0, message: "File không có trang tính nào" }] };

  // Tìm dòng tiêu đề trong 10 dòng đầu.
  let headerRow = 0;
  const cols: Partial<Record<"date" | "meal" | "dish", number>> = {};
  for (let r = 1; r <= Math.min(10, ws.rowCount) && !headerRow; r++) {
    ws.getRow(r).eachCell((cell, c) => {
      const h = stripAccents(cellText(cell.value));
      if (h === "ngay") cols.date = c;
      else if (h === "bua") cols.meal = c;
      else if (h === "mon" || h === "ten mon") cols.dish = c;
    });
    if (cols.date && cols.meal && cols.dish) headerRow = r;
    else for (const k of Object.keys(cols)) delete cols[k as keyof typeof cols];
  }
  if (!headerRow) {
    return { rows: [], errors: [{ row: 0, message: 'Không thấy dòng tiêu đề có đủ ba cột "Ngày", "Bữa", "Món"' }] };
  }

  const rows: MenuRow[] = [];
  const errors: RowError[] = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rawDate = row.getCell(cols.date!).value;
    const rawMeal = cellText(row.getCell(cols.meal!).value).trim();
    const dishName = cellText(row.getCell(cols.dish!).value).trim().replace(/\s+/g, " ");
    // Dòng chưa điền món (kể cả dòng trống trong file mẫu) thì bỏ qua.
    if (!dishName) continue;
    const serviceDate = parseDate(rawDate);
    const meal = parseMeal(rawMeal);
    if (!serviceDate) errors.push({ row: r, message: `Ngày "${cellText(rawDate)}" không hợp lệ, cần dạng ngày/tháng/năm` });
    if (!meal) errors.push({ row: r, message: `Bữa "${rawMeal}" không hợp lệ, cần Sáng, Trưa hoặc Tối` });
    if (serviceDate && meal) rows.push({ row: r, serviceDate, meal, dishName });
  }
  if (rows.length === 0 && errors.length === 0) {
    errors.push({ row: 0, message: "File không có dòng món nào" });
  }
  return { rows, errors };
}

export type ImportResult = { slots: number; added: number; removed: number };

/**
 * Áp dụng thực đơn từ file. Mỗi bữa có trong file được đặt đúng bằng danh sách món trong file
 * (thêm món mới, bỏ món không còn). Bữa không có trong file giữ nguyên.
 */
export async function importMenu(db: Db, params: { rows: MenuRow[]; now?: Date }): Promise<ImportResult> {
  const now = params.now ?? new Date();
  return db.$transaction(async (tx) => {
    const errors: RowError[] = [];
    const rules = await loadRules(tx);
    const dishes = await tx.dish.findMany();
    const byName = new Map(dishes.map((d) => [normalizeDishName(d.name), d]));

    const slots = new Map<string, { serviceDate: string; meal: Meal; dishIds: Set<number> }>();
    const lockedSlots = new Set<string>();
    for (const r of params.rows) {
      const dish = byName.get(normalizeDishName(r.dishName));
      if (!dish) {
        errors.push({ row: r.row, message: `Chưa có món "${r.dishName}" trong danh mục. Thêm món ở trang Danh mục món trước.` });
        continue;
      }
      const key = `${r.serviceDate}|${r.meal}`;
      if (isSlotLocked(rules, r.serviceDate, r.meal, now)) {
        if (!lockedSlots.has(key)) {
          errors.push({ row: r.row, message: `Bữa ${MEAL_LABEL[r.meal].toLowerCase()} ${labelDay(r.serviceDate)} đã qua giờ chốt` });
          lockedSlots.add(key);
        }
        continue;
      }
      if (!slots.has(key)) slots.set(key, { serviceDate: r.serviceDate, meal: r.meal, dishIds: new Set() });
      slots.get(key)!.dishIds.add(dish.id);
    }

    let added = 0;
    let removed = 0;
    const dishName = new Map(dishes.map((d) => [d.id, d.name]));
    for (const slot of slots.values()) {
      const serviceDate = toServiceDate(slot.serviceDate);
      const current = await tx.menuItem.findMany({ where: { serviceDate, meal: slot.meal } });
      const toRemove = current.filter((c) => !slot.dishIds.has(c.dishId));
      for (const item of toRemove) {
        const inUse = await ordersUsingDish(tx, slot.serviceDate, slot.meal, item.dishId);
        if (inUse > 0) {
          errors.push({
            row: 0,
            message: `Bữa ${MEAL_LABEL[slot.meal].toLowerCase()} ${labelDay(slot.serviceDate)}: file bỏ món "${dishName.get(item.dishId)}" nhưng đã có ${inUse} phiếu chọn món này`,
          });
        }
      }
      if (errors.length) continue;
      if (toRemove.length) {
        await tx.menuItem.deleteMany({ where: { id: { in: toRemove.map((i) => i.id) } } });
        removed += toRemove.length;
      }
      const { count } = await tx.menuItem.createMany({
        data: [...slot.dishIds].map((dishId) => ({ serviceDate, meal: slot.meal, dishId })),
        skipDuplicates: true,
      });
      added += count;
    }

    // Có lỗi thì ném ra để hủy cả giao dịch: không áp dụng dòng nào.
    if (errors.length) throw new OrderError("IMPORT_INVALID", "File có lỗi, chưa áp dụng dòng nào", { errors });
    return { slots: slots.size, added, removed };
  });
}

/** File mẫu cho một tuần: điền sẵn thực đơn hiện có, kèm danh sách món để chọn. */
export async function buildMenuTemplate(db: Db, monday: string): Promise<Uint8Array<ArrayBuffer>> {
  const menu = await getWeekMenu(db, { monday });
  const dishes = await db.dish.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Thuc don");
  ws.columns = [
    { header: "Ngày", key: "date", width: 14 },
    { header: "Bữa", key: "meal", width: 10 },
    { header: "Món", key: "dish", width: 36 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];

  for (const day of menu.days) {
    const dateText = `${day.date.slice(8, 10)}/${day.date.slice(5, 7)}/${day.date.slice(0, 4)}`;
    for (const m of day.meals) {
      // Món đang có, thêm 2 dòng trống để bếp điền thêm.
      for (const d of m.dishes) ws.addRow({ date: dateText, meal: m.label, dish: d.name });
      for (let i = 0; i < Math.max(2, 4 - m.dishes.length); i++) ws.addRow({ date: dateText, meal: m.label, dish: "" });
    }
  }
  // Cột Ngày để dạng chữ, tránh Excel tự đổi ngày theo kiểu Mỹ.
  ws.getColumn(1).numFmt = "@";

  const list = wb.addWorksheet("Danh sach mon");
  list.columns = [
    { header: "Món", key: "name", width: 36 },
    { header: "Nhóm", key: "category", width: 12 },
  ];
  list.getRow(1).font = { bold: true };
  for (const d of dishes) list.addRow({ name: d.name, category: d.category });

  const last = ws.rowCount + 200;
  for (let r = 2; r <= last; r++) {
    ws.getCell(r, 2).dataValidation = { type: "list", allowBlank: true, formulae: ['"Sáng,Trưa,Tối"'] };
    if (dishes.length) {
      ws.getCell(r, 3).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`'Danh sach mon'!$A$2:$A$${dishes.length + 1}`],
      };
    }
  }

  // ExcelJS trả về Buffer của Node; chép sang Uint8Array để dùng thẳng làm body của Response.
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as unknown as ArrayLike<number>);
}

export { MEAL_LABEL };
