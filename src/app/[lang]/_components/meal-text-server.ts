import { getExtracted } from "next-intl/server";
import type { MealText } from "./meal-text";

/** Như useMealText, cho server component async và server action. */
export async function getMealText(): Promise<MealText> {
  const t = await getExtracted();
  const name = { SANG: t("Sáng"), TRUA: t("Trưa"), TOI: t("Tối") };
  const title = { SANG: t("Bữa sáng"), TRUA: t("Bữa trưa"), TOI: t("Bữa tối") };
  return { name: (m) => name[m], title: (m) => title[m] };
}
