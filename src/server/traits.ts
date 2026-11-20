// Thẻ thành phần của món (bếp gắn một lần theo món trong danh mục) và cách khớp với kiêng khem của người bệnh.
// Chỉ hàm thuần, dùng được ở cả máy chủ và trình duyệt.

export const TRAITS = [
  { code: "HAI_SAN", label: "Hải sản" },
  { code: "BO", label: "Bò" },
  { code: "LON", label: "Lợn" },
  { code: "GA", label: "Gà" },
  { code: "CAY", label: "Cay" },
  { code: "NHIEU_MO", label: "Nhiều mỡ" },
  { code: "MAN", label: "Mặn" },
  { code: "CHAY", label: "Chay được" },
] as const;
export type Trait = (typeof TRAITS)[number]["code"];
export const TRAIT_CODES = TRAITS.map((t) => t.code) as [Trait, ...Trait[]];
export const TRAIT_LABEL: Record<string, string> = Object.fromEntries(TRAITS.map((t) => [t.code, t.label]));

/**
 * Mục kiêng (restriction_tag.code) → điều kiện món bị trùng và lý do hiện cho người dùng.
 * "Ăn chay" ngược lại: món không có thẻ Chay được là trùng.
 */
const RULES: Record<string, { hit: (t: string[]) => boolean; reason: string; needsAll?: boolean }> = {
  KIENG_HAI_SAN: { hit: (t) => t.includes("HAI_SAN"), reason: "Có hải sản" },
  KIENG_BO: { hit: (t) => t.includes("BO"), reason: "Có thịt bò" },
  KHONG_CAY: { hit: (t) => t.includes("CAY"), reason: "Món cay" },
  KHONG_MO: { hit: (t) => t.includes("NHIEU_MO"), reason: "Nhiều mỡ" },
  AN_NHAT: { hit: (t) => t.includes("MAN"), reason: "Món mặn" },
  HALAL: { hit: (t) => t.includes("LON"), reason: "Có thịt lợn" },
  // Chỉ kết luận "không chay" khi mọi món đã gắn thẻ.
  CHAY: { hit: (t) => !t.includes("CHAY"), reason: "Không phải món chay", needsAll: true },
};

/**
 * Thẻ của một lựa chọn: tagged = bếp đã gắn thẻ cho món (với suất cơm: mọi món trong suất cơm đều đã gắn).
 * maybe = thẻ AI gợi ý cho phần chưa được bếp gắn thẻ: chỉ để cảnh báo mức "có thể", không bao giờ để kết luận món an toàn.
 */
export type DishTraits = { traits: string[]; tagged: boolean; maybe?: string[] };

/**
 * Lý do món trùng với các mục kiêng đang bật. Món chưa gắn thẻ thì không có thẻ nên không cảnh báo;
 * suất cơm có một phần món đã gắn thẻ vẫn báo theo các thẻ đã biết (vd. có món bò), trừ "không chay".
 */
export function traitConflicts(dish: DishTraits, restrictions: string[]): string[] {
  return restrictions.flatMap((r) => {
    const rule = RULES[r];
    return rule && (dish.tagged || !rule.needsAll) && rule.hit(dish.traits) ? [rule.reason] : [];
  });
}

/** Gộp thẻ các món trong suất cơm: món trong suất cơm có thẻ nào thì suất cơm có thẻ đó; Chay được chỉ khi mọi món đều chay. */
export function mergeTraits(items: DishTraits[]): DishTraits & { maybe: string[] } {
  if (!items.length) return { traits: [], tagged: false, maybe: [] };
  const all = new Set(items.flatMap((i) => i.traits.filter((t) => t !== "CHAY")));
  if (items.every((i) => i.traits.includes("CHAY"))) all.add("CHAY");
  const maybe = new Set(items.flatMap((i) => (i.tagged ? [] : (i.maybe ?? []))));
  return { traits: TRAIT_CODES.filter((c) => all.has(c)), tagged: items.every((i) => i.tagged), maybe: TRAIT_CODES.filter((c) => maybe.has(c)) };
}

/** Thẻ AI gợi ý của một món (dòng dish) khi bếp chưa gắn thẻ. */
export function maybeTraits(d: { traitsSet: boolean; traitsSuggested?: string[]; traitsSuggestedAt?: Date | null }): string[] {
  return !d.traitsSet && d.traitsSuggestedAt ? (d.traitsSuggested ?? []) : [];
}

const MAYBE_TEXT: Record<string, string> = {
  KIENG_HAI_SAN: "Có thể có hải sản",
  KIENG_BO: "Có thể có thịt bò",
  KHONG_CAY: "Có thể cay",
  KHONG_MO: "Có thể nhiều mỡ",
  AN_NHAT: "Có thể mặn",
  HALAL: "Có thể có thịt lợn",
};

/**
 * Cảnh báo mức nhẹ theo thẻ AI gợi ý mà bếp chưa xác nhận, vd. "Có thể có thịt bò, bếp chưa xác nhận".
 * Không chặn; mục đã có cảnh báo chắc chắn (traitConflicts) thì không nhắc lại. Không dùng cho "Ăn chay".
 */
export function maybeConflicts(dish: DishTraits, restrictions: string[]): string[] {
  if (!dish.maybe?.length) return [];
  const sure = new Set(traitConflicts(dish, restrictions));
  return restrictions.flatMap((r) => {
    const rule = RULES[r];
    if (!rule || rule.needsAll || !MAYBE_TEXT[r] || sure.has(rule.reason) || !rule.hit(dish.maybe!)) return [];
    return [`${MAYBE_TEXT[r]}, bếp chưa xác nhận`];
  });
}

/**
 * Món thay cho người bệnh: món đã được bếp gắn thẻ, không trùng mục kiêng nào (kể cả mức "có thể") và hợp chế độ ăn.
 * Chỉ lọc theo thẻ, không gọi AI.
 */
export function safeAlternatives<T extends DishTraits & { dishId: number; diets?: string[] }>(
  dishes: T[],
  restrictions: string[],
  opts: { dietCode?: string; except?: number; limit?: number } = {},
): T[] {
  return dishes
    .filter(
      (d) =>
        d.dishId !== opts.except &&
        d.tagged &&
        !traitConflicts(d, restrictions).length &&
        !maybeConflicts(d, restrictions).length &&
        (!opts.dietCode || !d.diets?.length || d.diets.includes(opts.dietCode)),
    )
    .slice(0, opts.limit ?? 3);
}

/**
 * Gợi ý phải được bếp xem riêng, không nhận hàng loạt: AI không chắc, hoặc AI đoán món không có thẻ nào
 * (nhận vào sẽ thành "đã gắn thẻ, không có gì cần kiêng", tức kết luận an toàn từ phỏng đoán).
 */
export function needsOwnReview(s: { unsure: boolean; traits: string[] }): boolean {
  return s.unsure || !s.traits.length;
}
