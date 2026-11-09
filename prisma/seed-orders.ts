// Phiếu MOCK cho 12 bệnh nhân đầu: hôm nay và ngày mai, một số có suất khách, vài bữa bỏ trống.
// Chạy sau npm run db:seed: npm run db:seed:phieu
import { PrismaClient, type Meal } from "@prisma/client";
import { saveOrder } from "../src/server/orders";
import { addDays, vnToday } from "../src/server/time";
const db = new PrismaClient();
(async () => {
  const today = vnToday();
  const early = new Date(`${addDays(today, -1)}T05:00:00Z`); // 12:00 hôm qua, mọi bữa hôm nay còn mở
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
          actor: { channel: "QR" }, now: day === today ? early : new Date(),
        });
        n++;
      }
    }
  }
  console.log("Đã sinh phiếu mock cho", adms.length, "bệnh nhân");
  await db.$disconnect();
})();
