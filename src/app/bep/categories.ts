// Nhóm món trong danh mục (BEP04). Dùng ở cả máy chủ và trình duyệt.
export const CATEGORIES = [
  ["com", "Cơm"],
  ["chao", "Cháo"],
  ["pho", "Phở"],
  ["bun", "Bún, miến"],
  ["banhmi", "Bánh mì"],
  ["ngucoc", "Ngũ cốc, sữa"],
  ["sup", "Súp"],
  ["khac", "Khác"],
] as const;

export const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES);
