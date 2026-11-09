// Phiếu MOCK cho 12 bệnh nhân đầu: hôm nay và ngày mai, một số có suất khách, vài bữa bỏ trống.
// Chạy sau npm run db:seed: npm run db:seed:phieu
import { PrismaClient, type Meal } from "@prisma/client";
import { saveOrder } from "../src/server/orders";
import { addDays, vnToday } from "../src/server/time";
const db = new PrismaClient();
(async () => {
  const today = vnToday();
  const early = new Date(`${addDays(today, -1)}T05:00:00Z`); // 12:00 hôm qua: mọi bữa hôm nay và ngày mai còn mở, chạy lúc nào trong ngày cũng được
  const adms = await db.admission.findMany({ where: { dischargedAt: null }, take: 12, orderBy: { id: "asc" } });
  let n = 0;
  for (const [i, a] of adms.entries()) {
    for (const day of [today, addDays(today, 1)]) {
      for (const meal of ["SANG", "TRUA", "TOI"] as Meal[]) {
        if ((i + n) % 5 === 4) { n++; continue; }
        const items = await db.menuItem.findMany({ where: { serviceDate: new Date(`${day}T00:00:00Z`), meal } });
        const dish = items[(i + n) % items.length];
        await saveOrder(db, {
          admissionId: a.id, serviceDate: day, meal, expectedVersion: null,
          patient: { dishId: dish.dishId }, guests: i % 4 === 0 ? [{ dishId: dish.dishId, quantity: 2 }] : [],
          actor: { channel: "QR" }, now: early,
        });
        n++;
      }
    }
  }
  // Vài tình huống để thử màn điều dưỡng: phiếu cần xem lại, mã bị khóa, sắp ra viện, đã ra viện còn phiếu.
  const [rv, khoa, sap, roi] = [adms[1], adms[2], adms[3], adms[9]];
  if (rv) await db.mealOrder.updateMany({ where: { admissionId: rv.id, serviceDate: new Date(`${addDays(today, 1)}T00:00:00Z`) }, data: { needsReview: true } });
  if (khoa) await db.admission.update({ where: { id: khoa.id }, data: { failedAttempts: 5, lockedUntil: new Date(Date.now() + 10 * 60_000) } });
  if (sap) await db.admission.update({ where: { id: sap.id }, data: { plannedDischargeAt: new Date(Date.now() + 2 * 3600_000) } });
  if (roi) await db.admission.update({ where: { id: roi.id }, data: { dischargedAt: new Date(Date.now() - 30 * 60_000) } });
  // Một phiếu điều dưỡng sửa sau giờ chốt (bếp thấy ở mục "Đổi sau giờ chốt" của bảng điều phối), nếu trưa nay đã chốt.
  const first = adms[0];
  const lunch = first && (await db.mealOrder.findFirst({ where: { admissionId: first.id, serviceDate: new Date(`${today}T00:00:00Z`), meal: "TRUA" }, include: { lines: true } }));
  const p = lunch?.lines.find((l) => l.kind === "PATIENT");
  if (lunch && p) {
    await saveOrder(db, {
      admissionId: first.id, serviceDate: today, meal: "TRUA", expectedVersion: lunch.version,
      patient: { dishId: p.dishId }, guests: [{ dishId: p.dishId, quantity: 3 }],
      override: { reason: "Người nhà đến thêm" }, actor: { channel: "NURSE" },
    }).catch(() => undefined); // trưa chưa chốt thì bỏ qua
  }
  console.log("Đã sinh phiếu mock cho", adms.length, "bệnh nhân");
  await db.$disconnect();
})();
