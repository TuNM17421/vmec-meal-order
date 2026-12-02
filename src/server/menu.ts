// Thực đơn tuần của bếp: danh mục món, thêm hoặc bỏ món theo bữa, chép tuần trước, nhập từ Excel.
// Quy tắc:
//  - Bữa đã qua giờ chốt thì thực đơn bị khóa (bếp đang nấu theo phiếu đã chốt).
//  - Bỏ hoặc thay món đang có phiếu chọn thì vẫn cho, nhưng các phiếu đó được đánh dấu "cần chọn lại"
//    để PVP và người bệnh chọn món khác (giống khi đổi chế độ ăn).
//  - Có 2 loại thực đơn (Chung, Ở cữ). Sáng: các món để chọn 1. Trưa, tối: các thành phần của suất cơm.
//  - Số món mỗi bữa thường là sáng 3, trưa 6, tối 6 (thành phần suất cơm): vượt thì chỉ cảnh báo, không chặn.
//  - Nhập Excel là tất cả hoặc không gì cả: một dòng lỗi thì không áp dụng dòng nào.

import { TRAIT_CODES, maybeConflicts, maybeTraits, traitConflicts } from "./traits";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { Prisma, type Meal, type MealCutoff, type MenuTrack, type PrismaClient } from "@prisma/client";
import { TRACK_LABEL, isTrayMeal, standsAt } from "./options";
import { guessCategory } from "@/app/[lang]/(staff)/kitchen/categories";
import { z } from "zod";
import { OrderError } from "./errors";
import { audit, auditOp, changed, whoIs, type Actor } from "./audit";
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
export const USUAL_MAX_DISHES: Record<Meal, number> = { SANG: 3, TRUA: 6, TOI: 6 };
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

/**
 * Phiếu đang mở chọn món này trong bữa này, theo một loại thực đơn: suất bệnh nhân của khoa ăn thực đơn đó,
 * cộng suất khách nếu là thực đơn Chung (người nhà luôn đặt theo thực đơn Chung).
 */
async function ordersUsingDish(tx: Tx | Db, serviceDate: string, meal: Meal, dishId: number, track: MenuTrack): Promise<number[]> {
  const rows = await tx.mealOrder.findMany({
    where: {
      serviceDate: toServiceDate(serviceDate),
      meal,
      status: "OPEN",
      OR: [
        { room: { department: { menuTrack: track } }, lines: { some: { dishId, kind: "PATIENT" } } },
        ...(track === "CHUNG" ? [{ lines: { some: { dishId, kind: "GUEST" as const } } }] : []),
      ],
    },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Món "Suất cơm" của một loại thực đơn. */
async function trayDish(tx: Tx | Db, track: MenuTrack) {
  const d = await tx.dish.findUnique({ where: { mamTrack: track } });
  if (!d) throw new OrderError("DISH_NOT_FOUND", `Chưa có món Suất cơm cho thực đơn ${TRACK_LABEL[track]}`);
  return d;
}

/** Phiếu bị ảnh hưởng khi bỏ một món khỏi bữa: bữa sáng là phiếu chọn món đó; trưa, tối chỉ khi suất cơm hết thành phần. */
async function ordersHitByRemoval(tx: Tx | Db, p: { serviceDate: string; meal: Meal; track: MenuTrack; dishId: number; remaining: number }) {
  if (!isTrayMeal(p.meal)) return ordersUsingDish(tx, p.serviceDate, p.meal, p.dishId, p.track);
  if (p.remaining > 0) return [];
  return ordersUsingDish(tx, p.serviceDate, p.meal, (await trayDish(tx, p.track)).id, p.track);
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
  diets: z.array(z.string().min(1).max(20)).max(20).default([]),
  /** Món luôn có ở các bữa này (món gọi thay suất cơm, cháo, ngũ cốc buổi sáng). */
  standingMeals: z.array(z.enum(["SANG", "TRUA", "TOI"])).max(3).default([]),
  /** Thẻ thành phần cần báo. Có trường này (kể cả rỗng) là bếp đã gắn thẻ cho món. */
  traits: z.array(z.enum(TRAIT_CODES)).max(TRAIT_CODES.length).optional(),
});

function dishData(input: z.output<typeof dishSchema>) {
  const { traits, ...rest } = input;
  return traits ? { ...rest, traits: TRAIT_CODES.filter((c) => traits.includes(c)), traitsSet: true } : rest;
}

/** Buổi sáng trong nhóm Cháo chỉ cháo thịt lợn được là món luôn có (standsAt): báo ngay khi bếp lưu món, không lặng lẽ bỏ qua. */
function checkBreakfast(input: z.output<typeof dishSchema>) {
  if (input.standingMeals.includes("SANG") && !standsAt(input, "SANG")) {
    throw new OrderError("STANDING_NOT_ALLOWED", "Buổi sáng chỉ Cháo thịt lợn được là món luôn có. Bỏ chọn Sáng, hoặc thêm món vào thực đơn của ngày.");
  }
}

export type DishInput = z.input<typeof dishSchema>;

/** Tên món chuẩn hóa để so khớp: bỏ khoảng trắng thừa, không phân biệt hoa thường. */
export function normalizeDishName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
}

export async function createDish(db: Db, raw: DishInput, by?: Actor) {
  const input = dishSchema.parse(raw);
  checkBreakfast(input);
  const all = await db.dish.findMany({ select: { name: true } });
  if (all.some((d) => normalizeDishName(d.name) === normalizeDishName(input.name))) {
    throw new OrderError("DISH_EXISTS", `Đã có món "${input.name}"`);
  }
  const who = await whoIs(db, by);
  const data = dishData(input);
  const [dish] = await db.$transaction([
    db.dish.create({ data }),
    auditOp(db, who, { category: "MENU", action: "DISH_CREATE", subject: input.name, summary: `Thêm món "${input.name}" vào danh mục`, after: JSON.parse(JSON.stringify(data)) }),
  ]);
  return dish;
}

export async function updateDish(db: Db, id: number, raw: DishInput, by?: Actor) {
  const input = dishSchema.parse(raw);
  checkBreakfast(input);
  const all = await db.dish.findMany({ select: { id: true, name: true } });
  if (!all.some((d) => d.id === id)) throw new OrderError("DISH_NOT_FOUND", "Không tìm thấy món");
  if (all.some((d) => d.id !== id && normalizeDishName(d.name) === normalizeDishName(input.name))) {
    throw new OrderError("DISH_EXISTS", `Đã có món "${input.name}"`);
  }
  const old = await db.dish.findUniqueOrThrow({ where: { id } });
  const data = dishData(input);
  const diff = changed(old as unknown as Record<string, unknown>, data as Record<string, unknown>);
  if (!diff.any) return old;
  const who = await whoIs(db, by);
  const [dish] = await db.$transaction([
    db.dish.update({ where: { id }, data }),
    auditOp(db, who, {
      category: "MENU",
      action: "DISH_UPDATE",
      subject: input.name,
      summary: `Sửa món "${old.name}"${old.name !== input.name ? ` thành "${input.name}"` : ""}`,
      before: diff.before,
      after: diff.after,
    }),
  ]);
  return dish;
}

// ---------------------------------------------------------------- Thực đơn tuần

export type WeekMenu = {
  monday: string;
  track: MenuTrack;
  days: {
    date: string;
    label: string;
    meals: {
      meal: Meal;
      label: string;
      locked: boolean;
      usualMax: number;
      /** Trưa, tối: các món là thành phần suất cơm; trayOrders = số phiếu chọn suất cơm. */
      tray: boolean;
      trayOrders: number;
      dishes: { dishId: number; name: string; category: string; orders: number }[];
    }[];
  }[];
};

export async function getWeekMenu(db: Db, params: { monday: string; track?: MenuTrack; now?: Date }): Promise<WeekMenu> {
  const now = params.now ?? new Date();
  const track = params.track ?? "CHUNG";
  const days = weekDays(params.monday);
  const from = toServiceDate(days[0]);
  const to = toServiceDate(days[6]);
  const tray = await db.dish.findUnique({ where: { mamTrack: track }, select: { id: true } });
  const [rules, items, lines] = await Promise.all([
    loadRules(db),
    db.menuItem.findMany({
      where: { serviceDate: { gte: from, lte: to }, track },
      include: { dish: true },
      orderBy: [{ dish: { category: "asc" } }, { dish: { name: "asc" } }],
    }),
    db.orderLine.findMany({
      where: {
        order: { serviceDate: { gte: from, lte: to }, status: "OPEN" },
        OR: [{ kind: "PATIENT", order: { room: { department: { menuTrack: track } } } }, ...(track === "CHUNG" ? [{ kind: "GUEST" as const }] : [])],
      },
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
    track,
    days: days.map((date) => ({
      date,
      label: labelDay(date),
      meals: MEALS.map(({ meal, label }) => ({
        meal,
        label,
        locked: isSlotLocked(rules, date, meal, now),
        usualMax: usualMax(rules, meal),
        tray: isTrayMeal(meal),
        trayOrders: tray ? (usage.get(`${date}|${meal}|${tray.id}`)?.size ?? 0) : 0,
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

type SlotParams = { serviceDate: string; meal: Meal; dishId: number; track?: MenuTrack; now?: Date };
const slotText = (p: { serviceDate: string; meal: Meal; track?: MenuTrack }) =>
  `bữa ${MEAL_LABEL[p.meal].toLowerCase()} ${p.serviceDate.slice(8, 10)}/${p.serviceDate.slice(5, 7)}${p.track && p.track !== "CHUNG" ? ` (${p.track})` : ""}`;

export async function addMenuItem(db: Db, params: SlotParams & { by?: Actor }) {
  const now = params.now ?? new Date();
  assertSlotOpen(await loadRules(db), params.serviceDate, params.meal, now);
  const dish = await db.dish.findUnique({ where: { id: params.dishId } });
  if (!dish || dish.mamTrack) throw new OrderError("DISH_NOT_FOUND", "Không tìm thấy món");
  const who = await whoIs(db, params.by);
  await db.$transaction(async (tx) => {
    const { count } = await tx.menuItem.createMany({
      data: [{ serviceDate: toServiceDate(params.serviceDate), meal: params.meal, track: params.track ?? "CHUNG", dishId: params.dishId }],
      skipDuplicates: true,
    });
    if (count) await audit(tx, who, { category: "MENU", action: "MENU_ADD", subject: dish.name, summary: `Thêm "${dish.name}" vào ${slotText(params)}` });
  });
}

/** Bỏ món khỏi một bữa. Phiếu đang chọn món đó được đánh dấu cần chọn lại. */
export async function removeMenuItem(db: Db, params: SlotParams & { actorId?: number }): Promise<{ flagged: number[] }> {
  const now = params.now ?? new Date();
  return db.$transaction(async (tx) => {
    assertSlotOpen(await loadRules(tx), params.serviceDate, params.meal, now);
    const dish = await tx.dish.findUnique({ where: { id: params.dishId } });
    if (!dish) throw new OrderError("DISH_NOT_FOUND", "Không tìm thấy món");
    const track = params.track ?? "CHUNG";
    const slot = { serviceDate: toServiceDate(params.serviceDate), meal: params.meal, track };
    await tx.menuItem.deleteMany({ where: { ...slot, dishId: params.dishId } });
    const remaining = await tx.menuItem.count({ where: slot });
    const flagged = await ordersHitByRemoval(tx, { ...params, track, remaining });
    await flagOrders(tx, flagged, dish.name, params.actorId);
    await audit(tx, await whoIs(tx, params.actorId ? { channel: "KITCHEN", userId: params.actorId } : null), {
      category: "MENU",
      action: "MENU_REMOVE",
      subject: dish.name,
      summary: `Bỏ "${dish.name}" khỏi ${slotText(params)}${flagged.length ? `, ${flagged.length} phiếu cần chọn lại` : ""}`,
      after: { flaggedOrders: flagged },
    });
    return { flagged };
  });
}

/**
 * Chép thực đơn tuần `fromMonday` sang tuần `toMonday`.
 * Chỉ thêm, không xóa món đã có. Bữa đã qua giờ chốt thì bỏ qua.
 */
export async function copyWeek(
  db: Db,
  params: { fromMonday: string; toMonday: string; track?: MenuTrack; now?: Date; by?: Actor },
): Promise<{ added: number; skippedLocked: number }> {
  const track = params.track ?? "CHUNG";
  const now = params.now ?? new Date();
  const rules = await loadRules(db);
  const shift = Math.round(
    (toServiceDate(params.toMonday).getTime() - toServiceDate(params.fromMonday).getTime()) / 864e5,
  );
  const fromDays = weekDays(params.fromMonday);
  const source = await db.menuItem.findMany({
    where: { serviceDate: { gte: toServiceDate(fromDays[0]), lte: toServiceDate(fromDays[6]) }, track },
  });
  let skippedLocked = 0;
  const data: { serviceDate: Date; meal: Meal; track: MenuTrack; dishId: number }[] = [];
  for (const item of source) {
    const target = addDays(formatServiceDate(item.serviceDate), shift);
    if (isSlotLocked(rules, target, item.meal, now)) {
      skippedLocked++;
      continue;
    }
    data.push({ serviceDate: toServiceDate(target), meal: item.meal, track, dishId: item.dishId });
  }
  const who = await whoIs(db, params.by);
  const count = await db.$transaction(async (tx) => {
    const { count } = await tx.menuItem.createMany({ data, skipDuplicates: true });
    await audit(tx, who, {
      category: "MENU",
      action: "MENU_COPY_WEEK",
      summary: `Chép thực đơn tuần ${params.fromMonday} sang tuần ${params.toMonday}: thêm ${count} món${skippedLocked ? `, bỏ qua ${skippedLocked} món ở bữa đã chốt` : ""}`,
      after: { track, added: count, skippedLocked },
    });
    return count;
  });
  return { added: count, skippedLocked };
}

// ---------------------------------------------------------------- Excel

export type MenuRow = { row: number; serviceDate: string; meal: Meal; track: MenuTrack; dishName: string };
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

/**
 * Một số công cụ (Open XML SDK, file xuất từ phần mềm khác) ghi XML có tiền tố "x:" (<x:worksheet>).
 * ExcelJS không đọc được kiểu này, nên bỏ tiền tố trước khi đọc. File lưu từ Excel giữ nguyên.
 */
async function normalizeXlsx(data: ArrayBuffer): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(data);
  let changed = false;
  for (const name of Object.keys(zip.files)) {
    if (!/^xl\/.*\.xml$/.test(name)) continue;
    let xml = await zip.file(name)!.async("string");
    const before = xml;
    const m = /<(\w+):(workbook|worksheet|sst|styleSheet)\b[^>]*xmlns:\1="http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main"/.exec(xml);
    if (m) {
      const p = m[1];
      xml = xml
        .replace(new RegExp(`<(/?)${p}:`, "g"), "<$1")
        .replace(new RegExp(`xmlns:${p}="http://schemas.openxmlformats.org/spreadsheetml/2006/main"`), 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"');
    }
    // Ô ngày ghi dạng ISO (t="d"): ExcelJS đọc sai, đổi sang số ngày kiểu Excel.
    xml = xml.replace(/<c([^>]*?)\s+t="d"([^>]*)><v>([^<]+)<\/v>/g, (all, a: string, b: string, iso: string) => {
      const t = Date.parse(iso);
      return Number.isNaN(t) ? all : `<c${a}${b}><v>${(t - Date.UTC(1899, 11, 30)) / 864e5}</v>`;
    });
    if (xml !== before) {
      zip.file(name, xml);
      changed = true;
    }
  }
  return changed ? zip.generateAsync({ type: "arraybuffer" }) : data;
}

/** Trang tính thuộc thực đơn ở cữ nếu tên trang hoặc tiêu đề có chữ "ở cữ". */
function sheetTrack(ws: ExcelJS.Worksheet, fallback: MenuTrack): MenuTrack {
  const head = [ws.name, ...[1, 2, 3].map((r) => cellText(ws.getRow(r).getCell(1).value))].map(stripAccents).join(" ");
  return /\bo cu\b/.test(head) ? "O_CU" : fallback;
}

const CHOOSE_LINE = /^chon \d+ trong/;

type SheetResult = { found: boolean; rows: MenuRow[]; errors: RowError[]; skipped: string[] };

/**
 * Đọc file Excel thực đơn. Mỗi trang tính một loại thực đơn (trang có chữ "ở cữ" là thực đơn Ở cữ,
 * còn lại theo `track`). Nhận 3 bố cục:
 *  - dọc: Ngày | Bữa | Món, mỗi dòng một món (file mẫu tải ở trang này);
 *  - ngang: Ngày | Sáng | Trưa | Tối, mỗi dòng một ngày, mỗi ô nhiều món cách nhau bằng dấu chấm phẩy;
 *  - lưới của viện: dòng "Ngày" có các ngày theo cột, cột A ghi bữa (gộp ô), mỗi ô một món.
 * Trang tính không có dòng tiêu đề nào (ví dụ "Danh sach mon") thì bỏ qua.
 */
export async function parseMenuWorkbook(
  data: ArrayBuffer,
  opts: { track?: MenuTrack } = {},
): Promise<{ rows: MenuRow[]; errors: RowError[]; skipped: string[] }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(await normalizeXlsx(data));
  } catch {
    return { rows: [], errors: [{ row: 0, message: "Không đọc được file. Hãy dùng file .xlsx (Excel), ví dụ file mẫu tải ở trang này." }], skipped: [] };
  }
  if (!wb.worksheets.length) return { rows: [], errors: [{ row: 0, message: "File không có trang tính nào" }], skipped: [] };
  const rows: MenuRow[] = [];
  const errors: RowError[] = [];
  const skipped: string[] = [];
  let found = false;
  const multi = wb.worksheets.length > 1;
  for (const ws of wb.worksheets) {
    const r = parseSheet(ws, sheetTrack(ws, opts.track ?? "CHUNG"));
    found ||= r.found;
    rows.push(...r.rows);
    // Nhiều trang tính thì ghi tên trang vào lỗi cho dễ tìm.
    errors.push(...r.errors.map((e) => (multi ? { ...e, message: `Trang "${ws.name}": ${e.message}` } : e)));
    skipped.push(...r.skipped.map((x) => (multi ? `Trang "${ws.name}": ${x}` : x)));
  }
  if (!found) {
    return {
      rows: [],
      errors: [{ row: 0, message: 'Không thấy dòng tiêu đề: cần "Ngày", "Bữa", "Món" hoặc "Ngày", "Sáng", "Trưa", "Tối", hoặc dòng "Ngày" có các ngày theo cột' }],
      skipped,
    };
  }
  if (rows.length === 0 && errors.length === 0) errors.push({ row: 0, message: "File không có dòng món nào" });
  return { rows, errors, skipped };
}

/**
 * Chữ trong các ô của từng trang tính (không gửi file gốc), để AI đọc file sai mẫu, theo số dòng Excel.
 * Ô ngày ghi dạng yyyy-mm-dd. Tối đa 400 dòng, 30 cột, 80 ký tự một ô; cắt bớt khi quá dài.
 */
export async function workbookCells(data: ArrayBuffer, maxChars = 40_000): Promise<{ sheet: string; rows: { row: number; cells: string[] }[] }[] | null> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(await normalizeXlsx(data));
  } catch {
    return null;
  }
  const out: { sheet: string; rows: { row: number; cells: string[] }[] }[] = [];
  let used = 0;
  for (const ws of wb.worksheets) {
    const rows: { row: number; cells: string[] }[] = [];
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n > 400 || used > maxChars) return;
      const cells: string[] = [];
      for (let c = 1; c <= Math.min(ws.columnCount, 30); c++) {
        const v = row.getCell(c).value;
        cells.push((v instanceof Date ? v.toISOString().slice(0, 10) : cellText(v)).replace(/\s+/g, " ").trim().slice(0, 80));
      }
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (!cells.length) return;
      used += cells.join("\t").length + 6;
      rows.push({ row: n, cells });
    });
    if (rows.length) out.push({ sheet: ws.name, rows });
  }
  return out;
}

/** Như workbookCells, mỗi dòng một chuỗi "số dòng<TAB>ô<TAB>ô…". */
export async function workbookText(data: ArrayBuffer, maxChars = 40_000): Promise<{ sheet: string; text: string }[] | null> {
  const sheets = await workbookCells(data, maxChars);
  return sheets && sheets.map((s) => ({ sheet: s.sheet, text: s.rows.map((r) => `${r.row}\t${r.cells.join("\t")}`).join("\n") }));
}

export { validIso };

function parseSheet(ws: ExcelJS.Worksheet, track: MenuTrack): SheetResult {
  const rows: MenuRow[] = [];
  const errors: RowError[] = [];
  const skipped: string[] = [];
  // Tìm dòng tiêu đề trong 10 dòng đầu.
  let headerRow = 0;
  let cols: Partial<Record<"date" | "meal" | "dish", number>> = {};
  let wide: Partial<Record<Meal, number>> = {};
  let grid: Map<number, string> | null = null;
  for (let r = 1; r <= Math.min(10, ws.rowCount) && !headerRow; r++) {
    cols = {};
    wide = {};
    const dates = new Map<number, string>();
    let dateLabel = false;
    ws.getRow(r).eachCell((cell, c) => {
      const h = stripAccents(cellText(cell.value));
      const asDate = cell.value instanceof Date ? parseDate(cell.value) : null;
      if (asDate) dates.set(c, asDate);
      else if (h === "ngay") {
        cols.date = c;
        dateLabel = true;
      } else if (h === "bua") cols.meal = c;
      else if (h === "mon" || h === "ten mon") cols.dish = c;
      else {
        const meal = parseMeal(h);
        if (meal) wide[meal] = c;
        const d = parseDate(cell.value);
        if (d) dates.set(c, d);
      }
    });
    if (dateLabel && dates.size >= 2) {
      grid = dates;
      headerRow = r;
    } else if (cols.date && ((cols.meal && cols.dish) || Object.keys(wide).length)) headerRow = r;
  }
  if (!headerRow) return { found: false, rows, errors, skipped };

  if (grid) {
    // Lưới của viện: cột A ghi bữa ở dòng đầu của nhóm (ô gộp), các dòng sau để trống thì vẫn thuộc bữa đó.
    let meal: Meal | null = null;
    let unknownMeal = "";
    for (let r = headerRow + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const label = cellText(row.getCell(1).value).trim();
      if (label) {
        const m = parseMeal(label);
        if (m) {
          meal = m;
          unknownMeal = "";
        } else if (stripAccents(label) === "bua") {
          continue;
        } else {
          meal = null;
          // Chỉ nhãn ngắn ("Bữa phụ") mới là tên bữa; dòng ghi chú dài ở cuối trang thì bỏ qua lặng lẽ.
          unknownMeal = /^bua\s/.test(stripAccents(label)) && label.split(/\s+/).length <= 3 ? label : "";
        }
      }
      for (const [c, serviceDate] of grid) {
        const dishName = cellText(row.getCell(c).value).trim().replace(/\s+/g, " ");
        if (!dishName || CHOOSE_LINE.test(stripAccents(dishName))) continue;
        if (meal) rows.push({ row: r, serviceDate, meal, track, dishName });
        else if (unknownMeal) {
          const note = `Bỏ qua "${unknownMeal}": hệ thống chưa có bữa này`;
          if (!skipped.includes(note)) skipped.push(note);
        }
      }
    }
    return { found: true, rows, errors, skipped };
  }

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
      if (serviceDate && meal) rows.push({ row: r, serviceDate, meal, track, dishName });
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
    for (const c of cells) for (const dishName of c.names) rows.push({ row: r, serviceDate, meal: c.meal, track, dishName });
  }
  return { found: true, rows, errors, skipped };
}

export type ImportPlan = {
  errors: RowError[];
  slots: {
    serviceDate: string;
    meal: Meal;
    track: MenuTrack;
    /** unknown: món chưa có trong danh mục, sẽ được thêm vào danh mục khi đăng (dishId 0). */
    dishes: { dishId: number; name: string; isNew: boolean; unknown?: boolean; hasPhoto: boolean; photoVersion: number | null }[];
    removed: { dishId: number; name: string; orders: number[] }[];
    overLimit: boolean;
  }[];
  added: number;
  removed: number;
  /** Số món mới sẽ thêm vào danh mục. */
  newDishes: number;
  newDishList: { name: string; meal: Meal }[];
  /** Số phiếu sẽ phải chọn lại vì món của họ bị rút (hoặc suất cơm hết thành phần). */
  affectedOrders: number;
  /**
   * Món mới đưa vào bữa trùng kiêng khem của người bệnh đang nằm (cùng loại thực đơn), vd. 3 người kiêng bò.
   * maybe = chỉ theo thẻ AI gợi ý, bếp chưa xác nhận. Món chưa có trong danh mục chưa có thẻ nên không xét.
   */
  clashes: { serviceDate: string; meal: Meal; track: MenuTrack; dish: string; restriction: string; patients: number; maybe: boolean }[];
};

/** Tính trước file sẽ đổi gì (không ghi gì vào cơ sở dữ liệu). */
export async function planMenuImport(db: Db | Tx, params: { rows: MenuRow[]; now?: Date }): Promise<ImportPlan> {
  const now = params.now ?? new Date();
  const errors: RowError[] = [];
  const rules = await loadRules(db);
  const all = await db.dish.findMany();
  const dishes = all.filter((d) => !d.mamTrack);
  // Nhận cả tên cũ "Mâm cơm…" trong file Excel soạn trước khi đổi tên thành "Suất cơm…".
  const trayNames = new Set(all.filter((d) => d.mamTrack).flatMap((d) => [d.name, d.name.replace(/^Suất cơm/i, "Mâm cơm")].map(normalizeDishName)));
  const byName = new Map(dishes.map((d) => [normalizeDishName(d.name), d]));
  const nameOf = new Map(dishes.map((d) => [d.id, d.name]));
  const photoOf = new Map(dishes.map((d) => [d.id, d.photoVersion]));

  type Wanted = { serviceDate: string; meal: Meal; track: MenuTrack; dishIds: number[]; unknown: string[]; row: number };
  const wanted = new Map<string, Wanted>();
  const lockedSlots = new Map<string, Wanted>();
  // Món mới theo thứ tự xuất hiện trong file: lấy cách viết ở lần đầu làm tên món.
  const newNames = new Map<string, { name: string; meal: Meal }>();
  for (const r of params.rows) {
    const key = `${r.serviceDate}|${r.meal}|${r.track}`;
    if (trayNames.has(normalizeDishName(r.dishName))) {
      errors.push({ row: r.row, message: `"${r.dishName.trim()}" là cả suất cơm, không phải một món: ghi các món trong suất cơm` });
      continue;
    }
    const dish = byName.get(normalizeDishName(r.dishName));
    const locked = isSlotLocked(rules, r.serviceDate, r.meal, now);
    const map = locked ? lockedSlots : wanted;
    if (!map.has(key)) map.set(key, { serviceDate: r.serviceDate, meal: r.meal, track: r.track, dishIds: [], unknown: [], row: r.row });
    const slot = map.get(key)!;
    if (!dish) {
      const n = normalizeDishName(r.dishName);
      if (!slot.unknown.some((u) => normalizeDishName(u) === n)) slot.unknown.push(r.dishName.trim());
      if (!locked && !newNames.has(n)) newNames.set(n, { name: r.dishName.normalize("NFC").trim().replace(/\s+/g, " "), meal: r.meal });
      continue;
    }
    if (!slot.dishIds.includes(dish.id)) slot.dishIds.push(dish.id);
  }

  // Bữa đã chốt: chỉ báo lỗi nếu file đổi món so với hiện tại (file của bếp thường chứa cả các bữa đã qua).
  for (const l of lockedSlots.values()) {
    const current = await db.menuItem.findMany({ where: { serviceDate: toServiceDate(l.serviceDate), meal: l.meal, track: l.track } });
    const same = !l.unknown.length && current.length === l.dishIds.length && current.every((c) => l.dishIds.includes(c.dishId));
    if (!same) {
      errors.push({
        row: l.row,
        message: `Bữa ${MEAL_LABEL[l.meal].toLowerCase()} ${labelDay(l.serviceDate)} (thực đơn ${TRACK_LABEL[l.track]}) đã qua giờ chốt, không đổi món được`,
      });
    }
  }

  const slots: ImportPlan["slots"] = [];
  let added = 0;
  let removed = 0;
  let affectedOrders = 0;
  const order = (w: Wanted) => w.serviceDate + w.meal + w.track;
  for (const w of [...wanted.values()].sort((a, b) => order(a).localeCompare(order(b)))) {
    const current = await db.menuItem.findMany({ where: { serviceDate: toServiceDate(w.serviceDate), meal: w.meal, track: w.track } });
    const currentIds = new Set(current.map((c) => c.dishId));
    const total = w.dishIds.length + w.unknown.length;
    const removedItems = [];
    for (const c of current.filter((c) => !w.dishIds.includes(c.dishId))) {
      const orders = await ordersHitByRemoval(db, { serviceDate: w.serviceDate, meal: w.meal, track: w.track, dishId: c.dishId, remaining: total });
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
    for (const name of w.unknown) slotDishes.push({ dishId: 0, name, isNew: true, unknown: true, hasPhoto: false, photoVersion: null });
    added += slotDishes.filter((d) => d.isNew).length;
    removed += removedItems.length;
    slots.push({
      serviceDate: w.serviceDate,
      meal: w.meal,
      track: w.track,
      dishes: slotDishes,
      removed: removedItems,
      overLimit: total > usualMax(rules, w.meal),
    });
  }
  return { errors, slots, added, removed, newDishes: newNames.size, newDishList: [...newNames.values()], affectedOrders, clashes: await importClashes(db, slots, dishes) };
}

async function importClashes(
  db: Db | Tx,
  slots: ImportPlan["slots"],
  dishes: { id: number; name: string; traits: string[]; traitsSet: boolean; traitsSuggested: string[]; traitsSuggestedAt: Date | null }[],
): Promise<ImportPlan["clashes"]> {
  const [admissions, tags] = await Promise.all([
    db.admission.findMany({
      where: { dischargedAt: null, restrictions: { isEmpty: false } },
      select: { restrictions: true, room: { select: { department: { select: { menuTrack: true } } } } },
    }),
    db.restrictionTag.findMany(),
  ]);
  if (!admissions.length) return [];
  const label = new Map(tags.map((t) => [t.code, t.label]));
  const byId = new Map(dishes.map((d) => [d.id, d]));
  const out: ImportPlan["clashes"] = [];
  for (const s of slots) {
    const here = admissions.filter((a) => a.room.department.menuTrack === s.track);
    for (const sd of s.dishes) {
      const d = sd.isNew && !sd.unknown ? byId.get(sd.dishId) : undefined;
      if (!d) continue;
      const t = { traits: d.traits, tagged: d.traitsSet, maybe: maybeTraits(d) };
      const codes = [...new Set(here.flatMap((a) => a.restrictions))];
      for (const code of codes) {
        const sure = traitConflicts(t, [code]).length > 0;
        const maybe = !sure && maybeConflicts(t, [code]).length > 0;
        if (!sure && !maybe) continue;
        const patients = here.filter((a) => a.restrictions.includes(code)).length;
        out.push({ serviceDate: s.serviceDate, meal: s.meal, track: s.track, dish: d.name, restriction: label.get(code) ?? code, patients, maybe });
      }
    }
  }
  return out;
}

export type ImportResult = { slots: number; added: number; removed: number; flagged: number; newDishes: number; created: { name: string; id: number }[] };

/**
 * Áp dụng thực đơn từ file. Mỗi bữa (của từng loại thực đơn) có trong file được đặt đúng bằng danh sách
 * món trong file (thêm món mới, bỏ món không còn). Bữa không có trong file giữ nguyên.
 * Món chưa có trong danh mục được thêm vào danh mục (nhóm đoán theo tên, bếp sửa lại sau).
 * Có lỗi thì không áp dụng dòng nào.
 */
export async function importMenu(
  db: Db,
  params: { rows: MenuRow[]; now?: Date; actorId?: number },
): Promise<ImportResult> {
  return db.$transaction(
    async (tx) => {
      const plan = await planMenuImport(tx, params);
      if (plan.errors.length) {
        throw new OrderError("IMPORT_INVALID", "File có lỗi, chưa áp dụng dòng nào", { errors: plan.errors });
      }
      // Thêm món mới vào danh mục trước, rồi mới gắn vào thực đơn.
      const created = new Map<string, number>();
      for (const d of plan.newDishList) {
        const dish = await tx.dish.create({ data: { name: d.name, category: guessCategory(d.name, isTrayMeal(d.meal)) } });
        created.set(normalizeDishName(d.name), dish.id);
      }
      let flagged = 0;
      for (const slot of plan.slots) {
        const where = { serviceDate: toServiceDate(slot.serviceDate), meal: slot.meal, track: slot.track };
        if (slot.removed.length) {
          await tx.menuItem.deleteMany({ where: { ...where, dishId: { in: slot.removed.map((r) => r.dishId) } } });
          for (const r of slot.removed) await flagOrders(tx, r.orders, r.name, params.actorId);
          flagged += slot.removed.reduce((n, r) => n + r.orders.length, 0);
        }
        await tx.menuItem.createMany({
          data: slot.dishes.map((d) => ({ ...where, dishId: d.unknown ? created.get(normalizeDishName(d.name))! : d.dishId })),
          skipDuplicates: true,
        });
      }
      await audit(tx, await whoIs(tx, params.actorId ? { channel: "KITCHEN", userId: params.actorId } : null), {
        category: "MENU",
        action: "MENU_IMPORT",
        summary: `Nhập thực đơn từ Excel: ${plan.slots.length} bữa, thêm ${plan.added} món, bỏ ${plan.removed} món, ${created.size} món mới vào danh mục${flagged ? `, ${flagged} phiếu cần chọn lại` : ""}`,
        after: { slots: plan.slots.map((x) => `${x.serviceDate} ${x.meal} ${x.track}`), added: plan.added, removed: plan.removed, newDishes: [...created.keys()], flagged },
      });
      return { slots: plan.slots.length, added: plan.added, removed: plan.removed, flagged, newDishes: created.size, created: plan.newDishList.map((d) => ({ name: d.name, id: created.get(normalizeDishName(d.name))! })) };
    },
    { timeout: 30_000 },
  );
}

/** File mẫu cho một tuần: điền sẵn thực đơn hiện có, kèm danh sách món để chọn. */
export async function buildMenuTemplate(db: Db, monday: string): Promise<Uint8Array<ArrayBuffer>> {
  const dishes = await db.dish.findMany({ where: { mamTrack: null }, orderBy: [{ category: "asc" }, { name: "asc" }] });
  const wb = new ExcelJS.Workbook();
  // Mỗi loại thực đơn một trang; trang có chữ "o cu" được nhập vào thực đơn Ở cữ.
  const sheets: ExcelJS.Worksheet[] = [];
  for (const track of ["CHUNG", "O_CU"] as const) {
    const menu = await getWeekMenu(db, { monday, track });
    const ws = wb.addWorksheet(track === "CHUNG" ? "Thuc don chung" : "Thuc don o cu");
    sheets.push(ws);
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
        // Món đang có, thêm dòng trống để bếp điền thêm (trưa, tối là các thành phần suất cơm).
        for (const d of m.dishes) ws.addRow({ date: dateText, meal: m.label, dish: d.name });
        for (let i = 0; i < Math.max(2, m.usualMax - m.dishes.length); i++) ws.addRow({ date: dateText, meal: m.label, dish: "" });
      }
    }
    // Cột Ngày để dạng chữ, tránh Excel tự đổi ngày theo kiểu Mỹ.
    ws.getColumn(1).numFmt = "@";
  }

  const list = wb.addWorksheet("Danh sach mon");
  list.columns = [
    { header: "Món", key: "name", width: 36 },
    { header: "Nhóm", key: "category", width: 12 },
  ];
  list.getRow(1).font = { bold: true };
  for (const d of dishes) list.addRow({ name: d.name, category: d.category });

  for (const ws of sheets) {
    const last = ws.rowCount + 200;
    for (let r = 2; r <= last; r++) {
      ws.getCell(r, 2).dataValidation = { type: "list", allowBlank: true, formulae: ['"Sáng,Trưa,Tối"'] };
      if (dishes.length) {
        // Gợi ý tên món có sẵn, vẫn cho gõ món mới (món mới được thêm vào danh mục khi đăng).
        ws.getCell(r, 3).dataValidation = {
          type: "list",
          allowBlank: true,
          showErrorMessage: false,
          formulae: [`'Danh sach mon'!$A$2:$A$${dishes.length + 1}`],
        };
      }
    }
  }

  // ExcelJS trả về Buffer của Node; chép sang Uint8Array để dùng thẳng làm body của Response.
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as unknown as ArrayLike<number>);
}

export { MEAL_LABEL };
