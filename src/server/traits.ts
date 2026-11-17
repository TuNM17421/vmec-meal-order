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

/** Thẻ của một lựa chọn: tagged = bếp đã gắn thẻ cho món (với suất cơm: mọi món trong suất cơm đều đã gắn). */
export type DishTraits = { traits: string[]; tagged: boolean };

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
export function mergeTraits(items: DishTraits[]): DishTraits {
  if (!items.length) return { traits: [], tagged: false };
  const all = new Set(items.flatMap((i) => i.traits.filter((t) => t !== "CHAY")));
  if (items.every((i) => i.traits.includes("CHAY"))) all.add("CHAY");
  return { traits: TRAIT_CODES.filter((c) => all.has(c)), tagged: items.every((i) => i.tagged) };
}
