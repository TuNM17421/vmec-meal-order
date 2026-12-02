import { PrismaClient, type Meal } from "@prisma/client";
import { withFieldEncryption } from "@/server/encrypted-db";
import { toServiceDate } from "@/server/time";

export const db = withFieldEncryption(new PrismaClient());

export const DAY = "2026-12-01";
export const NEXT_DAY = "2026-12-02";
/** 17:00 giờ VN ngày 30/11: mọi bữa ngày 1/12 còn mở. */
export const BEFORE_ALL_CUTOFFS = new Date("2026-11-30T10:00:00Z");
/** Chữ ký mẫu khi người nhà đặt suất khách qua QR (BN-03c). */
export const SIG = { signer: "FAMILY" as const, path: "M20,80 L60,40 L100,90 L140,50 L180,85" };

export async function resetDb() {
  // Nhật ký chỉ thêm dòng (trigger chặn TRUNCATE); bộ test bật cờ bảo trì trong cùng giao dịch để dọn.
  await db.$transaction([
    db.$executeRawUnsafe(`SELECT set_config('app.audit_maintenance', 'on', true)`),
    db.$executeRawUnsafe(`TRUNCATE "audit_log" RESTART IDENTITY`),
  ]);
  await db.$executeRawUnsafe(
    `TRUNCATE "order_event", "tray_feedback", "meal_rating", "order_line", "meal_order", "menu_item", "admission", "room", "department", "dish", "diet_code", "restriction_tag", "meal_cutoff", "staff_session", "staff_user", "patient_session", "app_setting", "live_change", "app_feedback", "ai_call", "weekly_summary" RESTART IDENTITY CASCADE`,
  );
}

export async function seedFixture() {
  await resetDb();
  // Giá suất khách theo bữa; 40.000 đ cho dễ tính.
  await db.mealCutoff.createMany({
    data: [
      { meal: "SANG", dayOffset: -1, time: "20:00", usualMax: 3, guestPrice: 40000 },
      { meal: "TRUA", dayOffset: 0, time: "09:00", guestPrice: 40000 },
      { meal: "TOI", dayOffset: 0, time: "14:00", guestPrice: 40000 },
    ],
  });
  await db.dietCode.create({ data: { code: "BT", name: "Bình thường" } });
  await db.restrictionTag.create({ data: { code: "KIENG_BO", label: "Kiêng bò" } });
  // Sáng: cháo, phở trong thực đơn ngày. Trưa, tối: "Cơm" là suất cơm của thực đơn Chung (thành phần: thịt kho, canh rau);
  // cháo là món gọi thay suất cơm buổi tối. Lựa chọn vì vậy giống bản cũ: trưa chỉ có Cơm, tối có Cơm và Cháo.
  const com = await db.dish.create({ data: { name: "Cơm", category: "Suất cơm", mamTrack: "CHUNG" } });
  const [chao, pho, banhmi, thit, canh] = await Promise.all(
    (
      [
        ["Cháo", "chao", ["TOI"]],
        ["Phở", "pho", []],
        ["Bánh mì", "banhmi", []],
        ["Thịt kho", "man", []],
        ["Canh rau", "canh", []],
      ] as const
    ).map(([name, category, standingMeals]) => db.dish.create({ data: { name, category, standingMeals: [...standingMeals] } })),
  );
  const menu: { day: string; meal: Meal; dishId: number }[] = [];
  for (const day of [DAY, NEXT_DAY]) {
    menu.push({ day, meal: "SANG", dishId: chao.id }, { day, meal: "SANG", dishId: pho.id });
    for (const meal of ["TRUA", "TOI"] as const) menu.push({ day, meal, dishId: thit.id }, { day, meal, dishId: canh.id });
  }
  await db.menuItem.createMany({
    data: menu.map((m) => ({ serviceDate: toServiceDate(m.day), meal: m.meal, dishId: m.dishId })),
  });
  const dep = await db.department.create({ data: { name: "Khoa thử", floor: 5 } });
  const room501 = await db.room.create({ data: { code: "501", departmentId: dep.id, qrToken: "token-501" } });
  const room502 = await db.room.create({ data: { code: "502", departmentId: dep.id, qrToken: "token-502" } });
  const a = await db.admission.create({ data: { roomId: room501.id, label: "Bệnh nhân A", dietCode: "BT", verifyCode: "1234" } });
  const b = await db.admission.create({ data: { roomId: room502.id, label: "Bệnh nhân B", dietCode: "BT", verifyCode: "5678" } });
  return { dishes: { chao, pho, com, banhmi, thit, canh }, rooms: { room501, room502 }, admissions: { a, b } };
}

/** Thông tin người bệnh mock cho admitPatient: PID 9 số 100000001…, nam, sinh 20/05/1980. */
export function P(n = 1) {
  return { pid: String(100000000 + n), fullName: "Nguyễn Văn Thử", gender: "NAM", birthDate: "1980-05-20" };
}

export async function expectCode(p: Promise<unknown>, code: string) {
  const { expect } = await import("vitest");
  const { OrderError } = await import("@/server/errors");
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(OrderError);
  expect((err as InstanceType<typeof OrderError>).code).toBe(code);
  return err as InstanceType<typeof OrderError>;
}
