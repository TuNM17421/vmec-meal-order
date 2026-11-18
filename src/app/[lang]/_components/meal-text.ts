// Tên bữa theo ngôn ngữ đang dùng: hook cho component thường, hàm async cho server component async và action.
import { useExtracted } from "next-intl";
import type { Meal } from "@prisma/client";

export type MealText = { name: (m: Meal) => string; title: (m: Meal) => string };

/** name: "Sáng"/"Breakfast"; title: "Bữa sáng"/"Breakfast". */
export function useMealText(): MealText {
  const t = useExtracted();
  const name = { SANG: t("Sáng"), TRUA: t("Trưa"), TOI: t("Tối") };
  const title = { SANG: t("Bữa sáng"), TRUA: t("Bữa trưa"), TOI: t("Bữa tối") };
  return { name: (m) => name[m], title: (m) => title[m] };
}
