// Nhóm món trong danh mục (BEP04). Dùng ở cả máy chủ và trình duyệt.
export const CATEGORIES = [
  ["man", "Món mặn"],
  ["rau", "Rau, củ"],
  ["canh", "Canh"],
  ["com", "Cơm"],
  ["chao", "Cháo"],
  ["pho", "Phở"],
  ["bun", "Bún, miến"],
  ["banhmi", "Bánh mì"],
  ["ngucoc", "Ngũ cốc, sữa"],
  ["sup", "Súp"],
  ["trangmieng", "Tráng miệng"],
  ["khac", "Khác"],
] as const;

export const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES);

/** Đoán nhóm của món mới khi nhập thực đơn từ Excel; bếp sửa lại được ở danh mục món. */
export function guessCategory(name: string, tray: boolean): string {
  const n = name.toLocaleLowerCase("vi");
  const has = (...w: string[]) => w.some((x) => n.includes(x));
  if (has("canh")) return "canh";
  if (has("hoa quả", "sữa chua", "chè", "bánh flan")) return "trangmieng";
  if (has("cháo")) return "chao";
  if (has("phở")) return "pho";
  if (has("súp")) return "sup";
  if (has("bánh mì")) return "banhmi";
  if (has("bún", "miến", "mỳ", "mì")) return "bun";
  if (has("ngũ cốc", "sữa")) return "ngucoc";
  if (has("cơm")) return "com";
  if (has("luộc", "rau", "salad", "củ")) return "rau";
  return tray ? "man" : "khac";
}
