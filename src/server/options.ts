// Lựa chọn của một bữa theo thực đơn của viện:
//  - Sáng: chọn 1 trong các món của ngày, cộng món thường trực buổi sáng (cháo thịt lợn, ngũ cốc).
//  - Trưa, tối: "Suất cơm" gồm mọi thành phần của ngày (2 món mặn, rau, canh, cơm, tráng miệng),
//    hoặc gọi 1 món thường trực thay suất cơm (gà ác hầm, mỳ Ý, cháo, cơm rang), không mất thêm phí.
// Người bệnh xem thực đơn theo khoa (Chung hoặc Ở cữ). Người nhà luôn đặt theo thực đơn Chung.
// Suất khách tính giá theo bữa (meal_cutoff.guest_price), không theo món.

import type { Meal, MenuTrack, Prisma, PrismaClient } from "@prisma/client";
import { toServiceDate } from "./time";
import { maybeTraits, mergeTraits } from "./traits";

type Db = PrismaClient | Prisma.TransactionClient;

export const TRACK_LABEL: Record<MenuTrack, string> = { CHUNG: "Chung", O_CU: "Ở cữ An Nhiên" };
export const MENU_TRACKS: MenuTrack[] = ["CHUNG", "O_CU"];

/** Bữa có suất cơm: thực đơn của ngày là các thành phần suất cơm, không phải các món để chọn 1. */
export function isTrayMeal(meal: Meal): boolean {
  return meal === "TRUA" || meal === "TOI";
}

/** Món cháo duy nhất bếp luôn có buổi sáng (quy định 01/12/2026). So theo tên chuẩn hóa vì món không có mã riêng. */
const BREAKFAST_PORRIDGE = "cháo thịt lợn";
const plainName = (name: string) => name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");

/**
 * Món có được đặt là món luôn có của bữa này không. Buổi sáng trong nhóm Cháo chỉ có cháo thịt lợn;
 * cháo bếp đăng trong thực đơn của ngày (menu_item) không thuộc quy định này.
 */
export function standsAt(d: { name: string; category: string; standingMeals: Meal[] }, meal: Meal): boolean {
  if (!d.standingMeals.includes(meal)) return false;
  const name = plainName(d.name);
  // Xếp nhầm nhóm nhưng tên là cháo thì vẫn tính là cháo.
  const porridge = d.category === "chao" || /^cháo(\s|$)/.test(name);
  return meal !== "SANG" || !porridge || name === BREAKFAST_PORRIDGE;
}

/** Lựa chọn nhỏ trong suất cơm. Không chọn thì bếp làm mặc định (cơm trắng, hoa quả). */
export const TRAY_CHOICES = [
  { code: "GAO_LUT", label: "Gạo lứt", instead: "Cơm trắng" },
  { code: "SUA_CHUA", label: "Sữa chua", instead: "Hoa quả" },
] as const;
export type TrayChoice = (typeof TRAY_CHOICES)[number]["code"];
export const TRAY_CHOICE_CODES: readonly string[] = TRAY_CHOICES.map((c) => c.code);
export const TRAY_CHOICE_LABEL: Record<string, string> = Object.fromEntries(TRAY_CHOICES.map((c) => [c.code, c.label]));

export type MealOption = {
  dishId: number;
  name: string;
  /** MAM: cả suất cơm; MON: một món. */
  kind: "MAM" | "MON";
  /** Thành phần suất cơm (chỉ MAM). */
  components: string[];
  /** Món thường trực (gọi thay suất cơm, hoặc món mặc định buổi sáng). */
  standing: boolean;
  diets: string[];
  photoVersion: number | null;
  /** Thẻ thành phần (suất cơm: gộp các món trong suất cơm) và bếp đã gắn thẻ chưa. */
  traits: string[];
  tagged: boolean;
  /** Thẻ AI gợi ý cho phần bếp chưa gắn thẻ: chỉ cảnh báo mức "có thể". */
  maybe: string[];
};

type DishRow = {
  id: number;
  name: string;
  diets: string[];
  photoVersion: number | null;
  standingMeals: Meal[];
  mamTrack: MenuTrack | null;
  traits: string[];
  traitsSet: boolean;
  traitsSuggested: string[];
  traitsSuggestedAt: Date | null;
};

/**
 * Lựa chọn của từng bữa trong một ngày, cho một loại thực đơn.
 * Trưa, tối chưa có thành phần suất cơm nào thì không có lựa chọn Suất cơm (bếp chưa đăng),
 * khi đó cũng không mở món thường trực để tránh đặt khi bếp chưa lên thực đơn.
 */
export async function mealOptions(db: Db, params: { date: string; track: MenuTrack; meals?: Meal[] }): Promise<Map<Meal, MealOption[]>> {
  const [items, extra] = await Promise.all([
    db.menuItem.findMany({
      where: { serviceDate: toServiceDate(params.date), track: params.track, ...(params.meals ? { meal: { in: params.meals } } : {}) },
      include: { dish: true },
      orderBy: { id: "asc" },
    }),
    db.dish.findMany({ where: { OR: [{ mamTrack: params.track }, { standingMeals: { isEmpty: false } }] }, orderBy: { name: "asc" } }),
  ]);
  const mam = extra.find((d) => d.mamTrack === params.track);
  const out = new Map<Meal, MealOption[]>();
  for (const meal of params.meals ?? (["SANG", "TRUA", "TOI"] as Meal[])) {
    const day = items.filter((i) => i.meal === meal);
    if (!day.length) {
      out.set(meal, []);
      continue;
    }
    const standing = extra.filter((d) => standsAt(d, meal) && !day.some((i) => i.dishId === d.id)).map((d) => option(d, "MON", true));
    if (isTrayMeal(meal)) {
      const tray: MealOption[] = mam
        ? [
            {
              dishId: mam.id,
              name: mam.name,
              kind: "MAM",
              components: day.map((i) => i.dish.name),
              standing: false,
              diets: [],
              photoVersion: mam.photoVersion,
              ...mergeTraits(day.map((i) => ({ traits: i.dish.traits, tagged: i.dish.traitsSet, maybe: maybeTraits(i.dish) }))),
            },
          ]
        : [];
      out.set(meal, [...tray, ...standing]);
    } else {
      out.set(meal, [...day.map((i) => option(i.dish, "MON", false)), ...standing]);
    }
  }
  return out;
}

function option(d: DishRow, kind: "MAM" | "MON", standing: boolean): MealOption {
  return { dishId: d.id, name: d.name, kind, components: [], standing, diets: d.diets, photoVersion: d.photoVersion, traits: d.traits, tagged: d.traitsSet, maybe: maybeTraits(d) };
}

/** Loại thực đơn của người bệnh: theo khoa của phòng đang nằm. */
export async function admissionTrack(db: Db, admissionId: number): Promise<MenuTrack> {
  const a = await db.admission.findUnique({ where: { id: admissionId }, select: { room: { select: { department: { select: { menuTrack: true } } } } } });
  return a?.room.department.menuTrack ?? "CHUNG";
}

/** Giá một suất khách theo bữa, đơn vị VND. */
export async function guestPrices(db: Db): Promise<Record<Meal, number>> {
  const rules = await db.mealCutoff.findMany({ select: { meal: true, guestPrice: true } });
  const out = { SANG: 0, TRUA: 0, TOI: 0 } as Record<Meal, number>;
  for (const r of rules) out[r.meal] = r.guestPrice;
  return out;
}
