// AI gợi ý nhóm món, thẻ thành phần và chế độ ăn hợp cho món chưa gắn thẻ (plan AI, mục 1b, 1c).
// Quy tắc:
//  - Chỉ gửi tên món và các danh mục (nhóm, thẻ, chế độ ăn). Không gửi gì về người bệnh.
//  - Kết quả lưu vào các cột *_suggested của món, chờ bếp duyệt. Duyệt mới chép sang category, traits, diets và traitsSet = true.
//  - Món đã gắn thẻ thì không hỏi lại. Món chưa có gợi ý vẫn chạy như cũ.
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { askJson, type AiClient } from "./ai";
import { TRAITS, TRAIT_CODES } from "./traits";
import { CATEGORIES } from "@/app/[lang]/(staff)/bep/categories";

type Db = PrismaClient;

/** Mỗi lần gọi tối đa bấy nhiêu món, để câu trả lời ngắn và nhanh. */
const BATCH = 40;

const SYSTEM = `Bạn giúp bếp bệnh viện ở Việt Nam phân loại món ăn theo tên món.
Với mỗi món, chọn:
- category: một mã nhóm món trong danh mục.
- traits: các thẻ thành phần cần báo cho người bệnh kiêng khem, chỉ trong danh mục thẻ. Đoán theo cách nấu phổ biến ở Việt Nam
  (vd. "Bò xào rau củ" có BO; "Canh chua cá" có HAI_SAN; "Thịt kho tàu" có LON, NHIEU_MO, MAN; "Đậu phụ sốt cà chua" có CHAY).
  CHAY chỉ khi món không có thịt, cá, hải sản, mỡ hay nước dùng động vật.
- diets: các mã chế độ ăn hợp với món, trong danh mục chế độ ăn. Không chắc thì để rỗng.
- unsure: true khi tên món mơ hồ (vd. "Món đặc biệt", "Canh thập cẩm") hoặc không đoán được thành phần chính.
Trả đúng một mục cho mỗi món, giữ nguyên số thứ tự "i".`;

export type DishSuggestion = { category: string | null; traits: string[]; diets: string[]; unsure: boolean };

/** Hỏi AI cho các món. Trả Map theo id; món AI không trả lời thì không có trong Map. */
export async function askDishSuggestions(
  db: Db | null,
  dishes: { id: number; name: string }[],
  diets: { code: string; name: string }[],
  client?: AiClient,
): Promise<Map<number, DishSuggestion>> {
  const out = new Map<number, DishSuggestion>();
  const dietCodes = diets.map((d) => d.code);
  const catCodes = CATEGORIES.map(([c]) => c) as unknown as [string, ...string[]];
  const Item = z.object({
    i: z.number().int(),
    category: z.enum(catCodes),
    traits: z.array(z.enum(TRAIT_CODES)),
    diets: z.array(z.string()),
    unsure: z.boolean(),
  });
  const catalog = [
    `Nhóm món: ${CATEGORIES.map(([c, l]) => `${c} (${l})`).join(", ")}`,
    `Thẻ thành phần: ${TRAITS.map((t) => `${t.code} (${t.label})`).join(", ")}`,
    `Chế độ ăn: ${diets.map((d) => `${d.code} (${d.name})`).join(", ")}`,
  ].join("\n");

  for (let k = 0; k < dishes.length; k += BATCH) {
    const part = dishes.slice(k, k + BATCH);
    const list = part.map((d, i) => `${i}. ${d.name.replace(/\s+/g, " ").slice(0, 80)}`).join("\n");
    const res = await askJson(db, {
      task: "gan-the",
      system: SYSTEM,
      prompt: `${catalog}\n\nDanh sách món (i. tên món):\n${list}`,
      schema: z.object({ items: z.array(Item) }),
      maxTokens: 8000,
      client,
    });
    for (const it of res?.items ?? []) {
      const d = part[it.i];
      if (!d || out.has(d.id)) continue;
      out.set(d.id, {
        category: it.category,
        traits: TRAIT_CODES.filter((c) => it.traits.includes(c)),
        diets: dietCodes.filter((c) => it.diets.includes(c)),
        unsure: it.unsure,
      });
    }
  }
  return out;
}

/** Gợi ý cho các món chưa gắn thẻ (mặc định: mọi món chưa gắn thẻ và chưa có gợi ý). Trả số món đã có gợi ý mới. */
export async function suggestDishTraits(db: Db, opts: { ids?: number[]; client?: AiClient } = {}): Promise<number> {
  const [dishes, diets] = await Promise.all([
    db.dish.findMany({
      where: { mamTrack: null, traitsSet: false, ...(opts.ids ? { id: { in: opts.ids } } : { traitsSuggestedAt: null }) },
      select: { id: true, name: true },
      orderBy: { id: "asc" },
      take: 400,
    }),
    db.dietCode.findMany({ where: { active: true }, select: { code: true, name: true } }),
  ]);
  if (!dishes.length) return 0;
  const got = await askDishSuggestions(db, dishes, diets, opts.client);
  const at = new Date();
  await db.$transaction(
    [...got].map(([id, s]) =>
      db.dish.update({
        where: { id },
        data: { categorySuggested: s.category, traitsSuggested: s.traits, dietsSuggested: s.diets, suggestUnsure: s.unsure, traitsSuggestedAt: at },
      }),
    ),
  );
  return got.size;
}

const CLEAR = { categorySuggested: null, traitsSuggested: [], dietsSuggested: [], suggestUnsure: false, traitsSuggestedAt: null };

/**
 * Bếp nhận gợi ý: chép sang category, traits (traitsSet = true), diets rồi xóa gợi ý.
 * Món đã được bếp gắn thẻ trong lúc chờ thì giữ thẻ của bếp, chỉ xóa gợi ý.
 */
export async function acceptDishSuggestions(db: Db, ids: number[]): Promise<number> {
  const dishes = await db.dish.findMany({ where: { id: { in: ids }, mamTrack: null, traitsSuggestedAt: { not: null } } });
  await db.$transaction(
    dishes.map((d) =>
      db.dish.update({
        where: { id: d.id },
        data: d.traitsSet
          ? CLEAR
          : {
              ...CLEAR,
              category: d.categorySuggested ?? d.category,
              traits: TRAIT_CODES.filter((c) => d.traitsSuggested.includes(c)),
              traitsSet: true,
              // Bếp đã khai báo chế độ ăn thì giữ; chưa khai báo mới lấy gợi ý.
              ...(d.diets.length ? {} : { diets: d.dietsSuggested }),
            },
      }),
    ),
  );
  return dishes.filter((d) => !d.traitsSet).length;
}

/** Bỏ gợi ý (bếp tự gắn thẻ). */
export async function dismissDishSuggestions(db: Db, ids: number[]): Promise<void> {
  await db.dish.updateMany({ where: { id: { in: ids } }, data: CLEAR });
}

/** Gợi ý cho món mới trong file (màn kiểm tra trước khi đăng). Món chưa có trong danh mục nên đi theo tên. */
export type NamedSuggestion = DishSuggestion & { name: string };

export const namedSuggestionsSchema = z
  .array(
    z.object({
      name: z.string().max(120),
      category: z.string().nullable(),
      traits: z.array(z.enum(TRAIT_CODES)).max(TRAIT_CODES.length),
      diets: z.array(z.string().max(20)).max(20),
      unsure: z.boolean(),
    }),
  )
  .max(400);

export async function suggestForNames(db: Db, names: string[], client?: AiClient): Promise<NamedSuggestion[]> {
  if (!names.length) return [];
  const diets = await db.dietCode.findMany({ where: { active: true }, select: { code: true, name: true } });
  const got = await askDishSuggestions(db, names.map((name, id) => ({ id, name })), diets, client);
  return names.flatMap((name, id) => {
    const s = got.get(id);
    return s ? [{ name, ...s }] : [];
  });
}

/**
 * Sau khi đăng: gắn gợi ý vào các món vừa tạo. accept = bếp đã bấm "Nhận tất cả" ở màn kiểm tra thì gắn thẳng
 * (traitsSet = true), không thì để chờ duyệt ở Danh mục món. Mã lạ (nhóm, chế độ ăn) bị bỏ qua.
 */
export async function applyNamedSuggestions(
  db: Db,
  created: { name: string; id: number }[],
  suggestions: NamedSuggestion[],
  accept: boolean,
): Promise<number> {
  const key = (n: string) => n.normalize("NFC").trim().toLocaleLowerCase("vi");
  const byName = new Map(suggestions.map((s) => [key(s.name), s]));
  const cats = new Set<string>(CATEGORIES.map(([c]) => c));
  const dietCodes = new Set((await db.dietCode.findMany({ select: { code: true } })).map((d) => d.code));
  const at = new Date();
  const updates = created.flatMap(({ name, id }) => {
    const s = byName.get(key(name));
    if (!s) return [];
    const category = s.category && cats.has(s.category) ? s.category : null;
    const traits = TRAIT_CODES.filter((c) => s.traits.includes(c));
    const diets = s.diets.filter((d) => dietCodes.has(d));
    return [
      db.dish.update({
        where: { id },
        data: accept
          ? { ...(category ? { category } : {}), traits, traitsSet: true, diets }
          : { categorySuggested: category, traitsSuggested: traits, dietsSuggested: diets, suggestUnsure: s.unsure, traitsSuggestedAt: at },
      }),
    ];
  });
  await db.$transaction(updates);
  return updates.length;
}
