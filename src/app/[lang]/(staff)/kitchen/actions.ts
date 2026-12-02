"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/server/db";
import { runAction, type ActionState } from "@/server/action-result";
import { requireStaff } from "@/server/session";
import {
  addMenuItem,
  copyWeek,
  createDish,
  importMenu,
  parseMenuWorkbook,
  planMenuImport,
  removeMenuItem,
  type ImportPlan,
  type MenuRow,
  updateDish,
} from "@/server/menu";
import { OrderError } from "@/server/errors";
import { addDays, labelDay, mondayOf } from "@/server/time";
import { attachPhotosByName, deleteDishPhoto, isImageFile, saveDishPhoto } from "@/server/photos";
import { TRAIT_CODES, TRAIT_LABEL } from "@/server/traits";
import { aiEnabled } from "@/server/ai";
import { createWeekSummary } from "@/server/ai-summary";
import { aiReadMenu, menuRowsSchema } from "@/server/ai-excel";
import { draftMenu, type DraftChange } from "@/server/ai-menu";
import {
  acceptDishSuggestions,
  applyNamedSuggestions,
  dismissDishSuggestions,
  namedSuggestionsSchema,
  suggestDishTraits,
  suggestForNames,
  type NamedSuggestion,
} from "@/server/ai-dishes";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày không hợp lệ"); // runAction dịch lỗi zod qua tr()
const track = z.enum(["CHUNG", "O_CU"]).catch("CHUNG");
const slotSchema = z.object({
  serviceDate: isoDate,
  meal: z.enum(["SANG", "TRUA", "TOI"]),
  track,
  dishId: z.coerce.number().int().positive("Chưa chọn món"),
});

export async function addMenuItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  return runAction(async () => {
    await addMenuItem(db, { ...slotSchema.parse(Object.fromEntries(formData)), by: { channel: "KITCHEN", userId: staff.id } });
    return t("Đã thêm món");
  });
}

export async function removeMenuItemAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  return runAction(async () => {
    const input = slotSchema.parse(Object.fromEntries(formData));
    const { flagged } = await removeMenuItem(db, { ...input, actorId: staff.id });
    const dish = await db.dish.findUnique({ where: { id: input.dishId }, select: { name: true } });
    const name = dish?.name ?? t("món");
    return {
      message: flagged.length ? t("Đã bỏ {dish}. {n, plural, other {# phiếu}} đã chọn món này được đánh dấu để chọn lại.", { dish: name, n: flagged.length }) : t("Đã bỏ {dish}", { dish: name }),
      // Hoàn tác thêm lại món vào bữa (phiếu đã đánh dấu chọn lại vẫn giữ đánh dấu).
      undo: { serviceDate: input.serviceDate, meal: input.meal, track: input.track, dishId: String(input.dishId) },
    };
  });
}

export async function copyPreviousWeekAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  return runAction(async () => {
    const monday = isoDate.parse(formData.get("monday"));
    const { added, skippedLocked } = await copyWeek(db, { by: { channel: "KITCHEN", userId: staff.id }, fromMonday: addDays(monday, -7), toMonday: monday, track: track.parse(formData.get("track")) });
    const locale = await getLocale();
    const locked = skippedLocked ? `, ${t("bỏ qua {n, plural, other {# món}} ở các bữa đã qua giờ chốt", { n: skippedLocked })}` : "";
    return added || skippedLocked
      ? t("Đã chép {n, plural, other {# món}} từ tuần {week}", { n: added, week: labelDay(addDays(monday, -7), locale) }) + locked
      : t("Tuần trước chưa có thực đơn, hoặc tuần này đã có đủ các món đó");
  });
}

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_PHOTOS = 60;

export type ImportState = {
  ok: boolean;
  message: string;
  rows?: { row: number; message: string }[];
  /** Bước 2: kết quả kiểm tra, chưa ghi gì vào thực đơn. */
  plan?: ImportPlan;
  fileName?: string;
  /** Số món trong file (đếm cả món lỗi). */
  dishCount?: number;
  /** Ảnh gửi kèm: đã gắn vào món nào, file nào không khớp tên món. */
  photos?: { saved: string[]; unmatched: string[] };
  /** Dòng trong file không nhập (ví dụ bữa phụ hệ thống chưa có). */
  skipped?: string[];
  /** Bước 2: các dòng AI đọc từ file sai mẫu; khi đăng gửi lại đúng các dòng này (không gọi AI lần nữa). */
  aiRows?: MenuRow[];
  /** Bước 2: nháp thực đơn 2 tuần do AI soạn (thay cho file); các lần đổi món kèm lý do tính từ số liệu. */
  draft?: { monday: string; base: { from: string; to: string }; changes: DraftChange[] };
  /** Bước 1: bộ đọc thường không đọc được và AI đang bật, hiện nút "Nhờ AI đọc file này". */
  aiCanRead?: boolean;
  /** Bước 2: AI gợi ý nhóm, thẻ, chế độ ăn cho món mới (khi bật AI). */
  ai?: NamedSuggestion[];
  /** Bước 3: đã đăng. aiApplied: số món mới đã gắn gợi ý AI (nhận luôn, hoặc chờ duyệt ở Danh mục món). */
  published?: { added: number; removed: number; flagged: number; newDishes: number; aiApplied?: number; aiPending?: number; aiAccepted?: boolean };
} | null;

function isXlsx(f: File) {
  return /\.xlsx$/i.test(f.name) || f.type.includes("spreadsheetml");
}

/**
 * Đăng thực đơn từ Excel theo 3 bước: tải file (kèm ảnh món), kiểm tra (xem trước), đăng.
 * Ảnh món gắn ngay ở bước kiểm tra (không ảnh hưởng thực đơn). Bước đăng đọc lại file và kiểm tra lại
 * từ đầu, không tin kết quả xem trước gửi từ trình duyệt.
 */
export async function importMenuAction(_: ImportState, formData: FormData): Promise<ImportState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  const xr = (rows: { row: number; message: string }[] | undefined) => rows?.map((r) => ({ ...r, message: x(r.message) }));
  const intent = formData.get("intent") === "publish" ? "publish" : "check";
  const files = [...formData.getAll("upload"), ...formData.getAll("photos")].filter((f): f is File => f instanceof File && f.size > 0);
  // Nháp AI soạn: không có file; khi đăng gửi lại đúng các dòng đã kiểm tra (aiRows).
  const draftMonday = String(formData.get("draft") ?? "");
  const isDraft = /^\d{4}-\d{2}-\d{2}$/.test(draftMonday);
  const file = files.find(isXlsx);
  if (!file && !isDraft) return { ok: false, message: t("Chưa có file Excel (.xlsx) thực đơn") };
  if (file && file.size > MAX_UPLOAD_BYTES) return { ok: false, message: t("File Excel quá lớn (tối đa 2 MB)") };

  let photos: { saved: string[]; unmatched: string[] } | undefined;
  if (intent === "check") {
    const images = files.filter((f) => f !== file && isImageFile(f));
    if (images.length > MAX_PHOTOS) return { ok: false, message: t("Gửi tối đa {n, number} ảnh mỗi lần", { n: MAX_PHOTOS }) };
    if (images.length) {
      try {
        photos = await attachPhotosByName(db, images);
      } catch (e) {
        if (e instanceof OrderError) return { ok: false, message: x(e.message) };
        throw e;
      }
    }
  }

  // Đọc bằng AI: lần kiểm tra thì gọi AI; lần đăng dùng lại đúng các dòng đã kiểm tra.
  const useAi = formData.get("useAi") === "1";
  let rows: MenuRow[];
  let skipped: string[] = [];
  let aiRows: MenuRow[] | undefined;
  let draft: NonNullable<ImportState>["draft"];
  let fileName = file?.name;
  if (isDraft) {
    if (!(await aiEnabled(db))) return { ok: false, message: t("AI gợi ý đang tắt") };
    const monday = mondayOf(draftMonday);
    fileName = t("Nháp AI 2 tuần từ {date}", { date: labelDay(monday, locale) });
    if (intent === "publish") {
      const sent = menuRowsSchema.safeParse(JSON.parse(String(formData.get("aiRows") || "[]")));
      if (!sent.success || !sent.data.length) return { ok: false, message: t("Thiếu nháp thực đơn, bấm soạn lại") };
      rows = sent.data;
    } else {
      const got = await draftMenu(db, { monday });
      if (got === "NO_BASE") return { ok: false, message: t("Hai tuần trước {date} chưa có thực đơn để làm nền. Đăng file hoặc sửa tay trên lưới trước.", { date: labelDay(monday, locale) }) };
      if (got === "AI_FAILED") return { ok: false, message: t("AI chưa soạn được nháp. Thử lại sau ít phút.") };
      rows = got.rows;
      skipped = got.dropped;
      draft = { monday, base: got.base, changes: got.changes };
    }
    aiRows = rows;
  } else if (useAi) {
    if (!file) return { ok: false, message: t("Chưa có file Excel (.xlsx) thực đơn") };
    if (!(await aiEnabled(db))) return { ok: false, message: t("AI gợi ý đang tắt") };
    if (intent === "publish") {
      const sent = menuRowsSchema.safeParse(JSON.parse(String(formData.get("aiRows") || "[]")));
      if (!sent.success || !sent.data.length) return { ok: false, message: t("Thiếu kết quả AI đọc file, bấm kiểm tra lại") };
      rows = sent.data;
    } else {
      const read = await aiReadMenu(db, await file.arrayBuffer());
      if (!read) return { ok: false, message: t("AI chưa đọc được file này. Thử lại, hoặc chép sang file mẫu."), fileName: file.name, aiCanRead: true };
      rows = read.rows;
      skipped = read.dropped;
    }
    aiRows = rows;
  } else {
    if (!file) return { ok: false, message: t("Chưa có file Excel (.xlsx) thực đơn") };
    const parsed = await parseMenuWorkbook(await file.arrayBuffer());
    skipped = parsed.skipped.map(x);
    if (parsed.errors.length) {
      return { ok: false, message: t("File có lỗi, sửa rồi tải lại"), rows: xr(parsed.errors), fileName: file.name, photos, skipped, aiCanRead: await aiEnabled(db) };
    }
    rows = parsed.rows;
  }
  const plan = await planMenuImport(db, { rows });
  const base = { plan, fileName, dishCount: rows.length, photos, skipped, aiRows, draft };
  if (plan.errors.length) {
    return { ok: false, message: t("File có lỗi, sửa rồi kiểm tra lại"), rows: xr(plan.errors), ...base };
  }
  if (intent === "check") {
    const ai = plan.newDishList.length && (await aiEnabled(db)) ? await suggestForNames(db, plan.newDishList.map((d) => d.name)) : undefined;
    return { ok: true, message: t("Kiểm tra xong, chưa đăng"), ...base, ai };
  }
  try {
    const r = await importMenu(db, { rows, actorId: staff.id });
    // Gợi ý AI gửi lại từ màn kiểm tra: chỉ là gợi ý bếp đã xem, mã được kiểm lại khi gắn.
    let aiApplied = 0;
    let aiPending = 0;
    const accept = formData.get("aiAccept") === "1";
    const sent = namedSuggestionsSchema.safeParse(JSON.parse(String(formData.get("aiSuggest") || "[]")));
    if (r.created.length && sent.success && sent.data.length) {
      const got = await applyNamedSuggestions(db, r.created, sent.data, accept);
      aiApplied = accept ? got.accepted : got.pending;
      aiPending = accept ? got.pending : 0;
    }
    refresh();
    return {
      ok: true,
      ...base,
      published: { added: r.added, removed: r.removed, flagged: r.flagged, newDishes: r.newDishes, aiApplied, aiPending, aiAccepted: accept },
      message: t("Đã đăng {n, plural, other {# bữa}}: thêm {added, plural, other {# món}}, bỏ {removed, plural, other {# món}}", { n: r.slots, added: r.added, removed: r.removed }) + (r.newDishes ? `, ${t("{n, plural, other {# món}} mới vào danh mục", { n: r.newDishes })}` : ""),
    };
  } catch (e) {
    if (e instanceof OrderError) {
      const rows = (e.details as { errors?: { row: number; message: string }[] } | undefined)?.errors;
      return { ok: false, message: x(e.message), rows: xr(rows), ...base };
    }
    throw e;
  }
}

const dishSchema = z.object({
  name: z.string(),
  category: z.string(),
  standingMeals: z.array(z.enum(["SANG", "TRUA", "TOI"])),
});

function dishInput(formData: FormData) {
  const raw = Object.fromEntries(formData);
  return {
    ...dishSchema.parse({ ...raw, standingMeals: formData.getAll("standingMeals").map(String),
      // Ô thẻ có mặt trong form (kể cả khi không bật thẻ nào) thì coi là bếp đã gắn thẻ cho món.
      traits: formData.has("traitsField") ? formData.getAll("traits").map(String) : undefined,
    }),
    diets: formData.getAll("diets").map(String),
  };
}

async function savePhotoFrom(formData: FormData, dishId: number) {
  const photo = formData.get("photo");
  if (photo instanceof File && photo.size > 0) {
    if (!isImageFile(photo)) throw new OrderError("IMPORT_INVALID", "Ảnh món phải là file ảnh (jpg, png, webp)");
    await saveDishPhoto(db, { dishId, data: await photo.arrayBuffer() });
  }
}

export async function createDishAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  return runAction(async () => {
    const dish = await createDish(db, dishInput(formData), { channel: "KITCHEN", userId: staff.id });
    await savePhotoFrom(formData, dish.id);
    const back = String(formData.get("back") ?? "");
    return { message: t("Đã thêm món \"{dish}\"", { dish: dish.name }), href: back.startsWith("/kitchen/") ? back : undefined };
  });
}

export async function updateDishAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const staff = await requireStaff("kitchen");
  const t = await getExtracted();
  return runAction(async () => {
    const id = z.coerce.number().int().positive().parse(formData.get("id"));
    const dish = await updateDish(db, id, dishInput(formData), { channel: "KITCHEN", userId: staff.id });
    await savePhotoFrom(formData, dish.id);
    if (formData.get("removePhoto") === "1") await deleteDishPhoto(db, dish.id);
    const back = String(formData.get("back") ?? "");
    return { message: t("Đã lưu \"{dish}\"", { dish: dish.name }), href: back.startsWith("/kitchen/") ? back : undefined };
  });
}

/**
 * Gắn thẻ thành phần ngay trên bảng danh mục, một hoặc nhiều món một lần.
 * mode=set: đặt đúng các thẻ gửi lên (rỗng = "Không có"); mode=add: thêm một thẻ; mode=remove: bỏ một thẻ.
 */
export async function setDishTraitsAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  const t = await getExtracted();
  const locale = await getLocale();
  return runAction(async () => {
    const ids = z.array(z.coerce.number().int().positive()).min(1, t("Chưa chọn món")).max(200).parse(formData.getAll("id"));
    const mode = z.enum(["set", "add", "remove"]).parse(formData.get("mode"));
    const traits = z.array(z.enum(TRAIT_CODES)).parse(formData.getAll("traits"));
    const dishes = await db.dish.findMany({ where: { id: { in: ids }, mamTrack: null }, select: { id: true, traits: true } });
    await db.$transaction(
      dishes.map((d) => {
        const next = new Set(mode === "set" ? traits : d.traits);
        if (mode === "add") traits.forEach((t) => next.add(t));
        if (mode === "remove") traits.forEach((t) => next.delete(t));
        // Chay được không đi cùng thịt, hải sản.
        if (mode === "add" && traits.some((t) => ["HAI_SAN", "BO", "LON", "GA"].includes(t))) next.delete("CHAY");
        return db.dish.update({
          where: { id: d.id },
          // Bếp tự gắn thẻ thì gợi ý AI không còn cần.
          data: { traits: TRAIT_CODES.filter((c) => next.has(c)), traitsSet: true, traitsSuggestedAt: null, categorySuggested: null, traitsSuggested: [], dietsSuggested: [] },
        });
      }),
    );
    const what = mode === "set" && !traits.length ? t("Không có thành phần cần báo") : traits.map((c) => tr(locale, TRAIT_LABEL[c])).join(", ");
    return dishes.length > 1 ? t("Đã gắn \"{what}\" cho {n, plural, other {# món}}", { what, n: dishes.length }) : mode === "remove" ? t("Đã bỏ thẻ {what}", { what }) : t("Đã lưu thẻ: {what}", { what: what || t("Không có") });
  });
}

/** Danh mục món: AI gợi ý thẻ cho mọi món chưa gắn thẻ và chưa có gợi ý. */
export async function suggestDishTraitsAction(): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    if (!(await aiEnabled(db))) throw new OrderError("AI_UNAVAILABLE", "AI gợi ý đang tắt");
    const n = await suggestDishTraits(db);
    if (!n) throw new OrderError("AI_UNAVAILABLE", "AI chưa gợi ý được lúc này, thử lại sau hoặc gắn thẻ bằng tay");
    refresh();
    return { message: `AI đã gợi ý cho ${n} món, xem và bấm Nhận`, href: "/kitchen/dishes?tag=ai" };
  });
}

/** Nhận (accept) hoặc bỏ gợi ý AI cho các món. */
export async function reviewDishSuggestionsAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    const ids = z.array(z.coerce.number().int().positive()).min(1, "Chưa chọn món").max(400).parse(formData.getAll("id"));
    if (formData.get("mode") === "bo") {
      await dismissDishSuggestions(db, ids);
      refresh();
      return ids.length > 1 ? `Đã bỏ gợi ý của ${ids.length} món` : "Đã bỏ gợi ý";
    }
    const bulk = formData.get("bulk") === "1";
    const n = await acceptDishSuggestions(db, ids, { bulk });
    refresh();
    const left = bulk ? ids.length - n : 0;
    return `Đã nhận gợi ý cho ${n} món` + (left > 0 ? `. ${left} món AI không chắc hoặc đoán không có thẻ, xem và nhận từng món.` : "");
  });
}

/** Thu khay: AI viết (hoặc viết lại) tóm tắt tuần từ số liệu gộp; câu không khớp số liệu bị bỏ. */
export async function weekSummaryAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("kitchen");
  return runAction(async () => {
    const monday = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(formData.get("monday"));
    if (!(await aiEnabled(db))) throw new OrderError("AI_UNAVAILABLE", "AI gợi ý đang tắt");
    const row = await createWeekSummary(db, { monday });
    if (!row) throw new OrderError("AI_UNAVAILABLE", "Chưa tạo được tóm tắt: tuần này chưa có món nào đủ 5 khay, hoặc AI chưa trả lời được. Thử lại sau.");
    refresh();
    return row.dropped ? `Đã tạo tóm tắt, bỏ ${row.dropped} câu có số liệu không khớp bảng` : "Đã tạo tóm tắt tuần";
  });
}
