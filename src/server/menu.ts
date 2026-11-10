// Thực đơn tuần của bếp: danh mục món, thêm hoặc bỏ món theo bữa, chép tuần trước, nhập từ Excel.
// Quy tắc:
//  - Bữa đã qua giờ chốt thì thực đơn bị khóa (bếp đang nấu theo phiếu đã chốt).
//  - Bỏ hoặc thay món đang có phiếu chọn thì vẫn cho, nhưng các phiếu đó được đánh dấu "cần chọn lại"
//    để PVP và người bệnh chọn món khác (giống khi đổi chế độ ăn).
//  - Số món mỗi bữa thường là sáng 3, trưa 4, tối 4: vượt thì chỉ cảnh báo, không chặn.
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
/** Số món thường lệ mặc định mỗi bữa; quản trị đổi được ở AD03 (cột meal_cutoff.usual_max). Vượt thì cảnh báo. */
export const USUAL_MAX_DISHES: Record<Meal, number> = { SANG: 3, TRUA: 4, TOI: 4 };
const usualMax = (rules: Map<Meal, MealCutoff>, meal: Meal) => rules.get(meal)?.usualMax ?? USUAL_MAX_DISHES[meal];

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

/** Phiếu đang mở đã chọn món này trong bữa này (cả suất bệnh nhân lẫn suất khách). */
async function ordersUsingDish(tx: Tx | Db, serviceDate: string, meal: Meal, dishId: number): Promise<number[]> {
  const rows = await tx.mealOrder.findMany({
    where: { serviceDate: toServiceDate(serviceDate), meal, status: "OPEN", lines: { some: { dishId } } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Đánh dấu các phiếu đang chọn món bị rút khỏi thực đơn để chọn lại, ghi vào lịch sử phiếu. */
async function flagOrders(tx: Tx, orderIds: number[], dishName: string, actorId?: number) {
  if (!orderIds.length) return;
  await tx.mealOrder.updateMany({ where: { id: { in: orderIds } }, data: { needsReview: true } });
  await tx.orderEvent.createMany({
    data: orderIds.map((orderId) => ({
      orderId,
      action: "FLAG_MENU_CHANGE",
      channel: "KITCHEN" as const,
      actorId,
      reason: `Bếp bỏ món "${dishName}" khỏi thực đơn`,
    })),
  });
}

// ---------------------------------------------------------------- Danh mục món

const dishSchema = z.object({
  name: z.string().trim().min(2, "Tên món quá ngắn").max(80),
  category: z.string().trim().min(1, "Chưa chọn nhóm món").max(30),
  guestPrice: z.number().int().min(0).max(10_000_000),
  diets: z.array(z.string().min(1).max(20)).max(20).default([]),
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
      usualMax: number;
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
        usualMax: usualMax(rules, meal),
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

/** Bỏ món khỏi một bữa. Phiếu đang chọn món đó được đánh dấu cần chọn lại. */
export async function removeMenuItem(db: Db, params: SlotParams & { actorId?: number }): Promise<{ flagged: number[] }> {
  const now = params.now ?? new Date();
  return db.$transaction(async (tx) => {
    assertSlotOpen(await loadRules(tx), params.serviceDate, params.meal, now);
    const dish = await tx.dish.findUnique({ where: { id: params.dishId } });
    if (!dish) throw new OrderError("DISH_NOT_FOUND", "Không tìm thấy món");
    const flagged = await ordersUsingDish(tx, params.serviceDate, params.meal, params.dishId);
    await tx.menuItem.deleteMany({
      where: { serviceDate: toServiceDate(params.serviceDate), meal: params.meal, dishId: params.dishId },
    });
    await flagOrders(tx, flagged, dish.name, params.actorId);
    return { flagged };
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

  // Tìm dòng tiêu đề trong 10 dòng đầu. Nhận 2 kiểu:
  //  - dọc: Ngày | Bữa | Món, mỗi dòng một món (file mẫu tải ở trang này);
  //  - ngang: Ngày | Sáng | Trưa | Tối, mỗi dòng một ngày, mỗi ô nhiều món cách nhau bằng dấu chấm phẩy.
  let headerRow = 0;
  let cols: Partial<Record<"date" | "meal" | "dish", number>> = {};
  let wide: Partial<Record<Meal, number>> = {};
  for (let r = 1; r <= Math.min(10, ws.rowCount) && !headerRow; r++) {
    cols = {};
    wide = {};
    ws.getRow(r).eachCell((cell, c) => {
      const h = stripAccents(cellText(cell.value));
      if (h === "ngay") cols.date = c;
      else if (h === "bua") cols.meal = c;
      else if (h === "mon" || h === "ten mon") cols.dish = c;
      else {
        const meal = parseMeal(h);
        if (meal) wide[meal] = c;
      }
    });
    if (cols.date && ((cols.meal && cols.dish) || Object.keys(wide).length)) headerRow = r;
  }
  if (!headerRow) {
    return {
      rows: [],
      errors: [{ row: 0, message: 'Không thấy dòng tiêu đề: cần "Ngày", "Bữa", "Món" hoặc "Ngày", "Sáng", "Trưa", "Tối"' }],
    };
  }

  const rows: MenuRow[] = [];
  const errors: RowError[] = [];
  const isLong = !!(cols.meal && cols.dish);
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rawDate = row.getCell(cols.date!).value;
    if (isLong) {
      const rawMeal = cellText(row.getCell(cols.meal!).value).trim();
      const dishName = cellText(row.getCell(cols.dish!).value).trim().replace(/\s+/g, " ");
      // Dòng chưa điền món (kể cả dòng trống trong file mẫu) thì bỏ qua.
      if (!dishName) continue;
      const serviceDate = parseDate(rawDate);
      const meal = parseMeal(rawMeal);
      if (!serviceDate) errors.push({ row: r, message: `Ngày "${cellText(rawDate)}" không hợp lệ, cần dạng ngày/tháng/năm` });
      if (!meal) errors.push({ row: r, message: `Bữa "${rawMeal}" không hợp lệ, cần Sáng, Trưa hoặc Tối` });
      if (serviceDate && meal) rows.push({ row: r, serviceDate, meal, dishName });
      continue;
    }
    const cells = (Object.entries(wide) as [Meal, number][]).map(([meal, c]) => ({
      meal,
      names: cellText(row.getCell(c).value)
        .split(/[;\n]/)
        .map((x) => x.trim().replace(/\s+/g, " "))
        .filter(Boolean),
    }));
    if (!cells.some((c) => c.names.length)) continue;
    const serviceDate = parseDate(rawDate);
    if (!serviceDate) {
      errors.push({ row: r, message: `Ngày "${cellText(rawDate)}" không hợp lệ, cần dạng ngày/tháng/năm` });
      continue;
    }
    for (const c of cells) for (const dishName of c.names) rows.push({ row: r, serviceDate, meal: c.meal, dishName });
  }
  if (rows.length === 0 && errors.length === 0) {
    errors.push({ row: 0, message: "File không có dòng món nào" });
  }
  return { rows, errors };
}

export type ImportPlan = {
  errors: RowError[];
  slots: {
    serviceDate: string;
    meal: Meal;
    /** dishId 0 + unknown: món chưa có trong danh mục (vẫn hiện trên lưới để bếp thấy lỗi ở đâu). */
    dishes: { dishId: number; name: string; isNew: boolean; unknown?: boolean; hasPhoto: boolean; photoVersion: number | null }[];
    removed: { dishId: number; name: string; orders: number[] }[];
    overLimit: boolean;
  }[];
  added: number;
  removed: number;
  /** Số phiếu sẽ phải chọn lại vì món của họ bị rút. */
  affectedOrders: number;
};

/** Tính trước file sẽ đổi gì (không ghi gì vào cơ sở dữ liệu). */
export async function planMenuImport(db: Db | Tx, params: { rows: MenuRow[]; now?: Date }): Promise<ImportPlan> {
  const now = params.now ?? new Date();
  const errors: RowError[] = [];
  const rules = await loadRules(db);
  const dishes = await db.dish.findMany();
  const byName = new Map(dishes.map((d) => [normalizeDishName(d.name), d]));
  const nameOf = new Map(dishes.map((d) => [d.id, d.name]));
  const photoOf = new Map(dishes.map((d) => [d.id, d.photoVersion]));

  const wanted = new Map<string, { serviceDate: string; meal: Meal; dishIds: number[]; unknown: string[] }>();
  const lockedSlots = new Map<string, { serviceDate: string; meal: Meal; row: number; dishIds: Set<number> }>();
  for (const r of params.rows) {
    const dish = byName.get(normalizeDishName(r.dishName));
    const key = `${r.serviceDate}|${r.meal}`;
    if (!dish) {
      errors.push({ row: r.row, message: `Chưa có món "${r.dishName}" trong danh mục` });
      if (!isSlotLocked(rules, r.serviceDate, r.meal, now)) {
        if (!wanted.has(key)) wanted.set(key, { serviceDate: r.serviceDate, meal: r.meal, dishIds: [], unknown: [] });
        wanted.get(key)!.unknown.push(r.dishName.trim());
      }
      continue;
    }
    if (isSlotLocked(rules, r.serviceDate, r.meal, now)) {
      // Bữa đã chốt: chỉ báo lỗi nếu file đổi món so với hiện tại (file mẫu chứa cả các bữa đã qua).
      if (!lockedSlots.has(key)) lockedSlots.set(key, { serviceDate: r.serviceDate, meal: r.meal, row: r.row, dishIds: new Set() });
      lockedSlots.get(key)!.dishIds.add(dish.id);
      continue;
    }
    if (!wanted.has(key)) wanted.set(key, { serviceDate: r.serviceDate, meal: r.meal, dishIds: [], unknown: [] });
    const slot = wanted.get(key)!;
    if (!slot.dishIds.includes(dish.id)) slot.dishIds.push(dish.id);
  }

  for (const l of lockedSlots.values()) {
    const current = await db.menuItem.findMany({ where: { serviceDate: toServiceDate(l.serviceDate), meal: l.meal } });
    const same = current.length === l.dishIds.size && current.every((c) => l.dishIds.has(c.dishId));
    if (!same) {
      errors.push({ row: l.row, message: `Bữa ${MEAL_LABEL[l.meal].toLowerCase()} ${labelDay(l.serviceDate)} đã qua giờ chốt, không đổi món được` });
    }
  }

  const slots: ImportPlan["slots"] = [];
  let added = 0;
  let removed = 0;
  let affectedOrders = 0;
  for (const w of [...wanted.values()].sort((a, b) => (a.serviceDate + a.meal).localeCompare(b.serviceDate + b.meal))) {
    const current = await db.menuItem.findMany({ where: { serviceDate: toServiceDate(w.serviceDate), meal: w.meal } });
    const currentIds = new Set(current.map((c) => c.dishId));
    const removedItems = [];
    for (const c of current.filter((c) => !w.dishIds.includes(c.dishId))) {
      const orders = await ordersUsingDish(db, w.serviceDate, w.meal, c.dishId);
      affectedOrders += orders.length;
      removedItems.push({ dishId: c.dishId, name: nameOf.get(c.dishId) ?? "", orders });
    }
    const slotDishes: ImportPlan["slots"][number]["dishes"] = w.dishIds.map((id) => ({
      dishId: id,
      name: nameOf.get(id) ?? "",
      isNew: !currentIds.has(id),
      hasPhoto: photoOf.get(id) != null,
      photoVersion: photoOf.get(id) ?? null,
    }));
    added += slotDishes.filter((d) => d.isNew).length;
    for (const name of w.unknown) slotDishes.push({ dishId: 0, name, isNew: true, unknown: true, hasPhoto: false, photoVersion: null });
    removed += removedItems.length;
    slots.push({
      serviceDate: w.serviceDate,
      meal: w.meal,
      dishes: slotDishes,
      removed: removedItems,
      overLimit: w.dishIds.length + w.unknown.length > usualMax(rules, w.meal),
    });
  }
  return { errors, slots, added, removed, affectedOrders };
}

export type ImportResult = { slots: number; added: number; removed: number; flagged: number };

/**
 * Áp dụng thực đơn từ file. Mỗi bữa có trong file được đặt đúng bằng danh sách món trong file
 * (thêm món mới, bỏ món không còn). Bữa không có trong file giữ nguyên.
 * Có lỗi thì không áp dụng dòng nào.
 */
export async function importMenu(
  db: Db,
  params: { rows: MenuRow[]; now?: Date; actorId?: number },
): Promise<ImportResult> {
  return db.$transaction(async (tx) => {
    const plan = await planMenuImport(tx, params);
    if (plan.errors.length) {
      throw new OrderError("IMPORT_INVALID", "File có lỗi, chưa áp dụng dòng nào", { errors: plan.errors });
    }
    let flagged = 0;
    for (const slot of plan.slots) {
      const serviceDate = toServiceDate(slot.serviceDate);
      if (slot.removed.length) {
        await tx.menuItem.deleteMany({
          where: { serviceDate, meal: slot.meal, dishId: { in: slot.removed.map((r) => r.dishId) } },
        });
        for (const r of slot.removed) await flagOrders(tx, r.orders, r.name, params.actorId);
        flagged += slot.removed.reduce((n, r) => n + r.orders.length, 0);
      }
      await tx.menuItem.createMany({
        data: slot.dishes.filter((d) => !d.unknown).map((d) => ({ serviceDate, meal: slot.meal, dishId: d.dishId })),
        skipDuplicates: true,
      });
    }
    return { slots: plan.slots.length, added: plan.added, removed: plan.removed, flagged };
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
