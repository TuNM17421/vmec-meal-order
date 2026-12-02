// Phiếu MOCK cho các bệnh nhân đang nằm viện (tối đa 12): hôm nay và ngày mai, một số có suất khách, vài bữa bỏ trống.
// Chạy sau npm run db:seed: npm run db:seed:phieu
import { PrismaClient, type Meal } from "@prisma/client";
import { withFieldEncryption } from "../src/server/encrypted-db";
import { saveOrder } from "../src/server/orders";
import { addDays, mondayOf, vnToday } from "../src/server/time";
import { isServed, lastServedMeal, serveInstant } from "../src/server/feedback";
import { admissionTrack, mealOptions } from "../src/server/options";
const db = withFieldEncryption(new PrismaClient());
/** Suất khách luôn theo thực đơn Chung. */
async function guestOptions(date: string, meal: Meal) {
  return (await mealOptions(db, { date, track: "CHUNG", meals: [meal] })).get(meal) ?? [];
}
/** Lựa chọn suất bệnh nhân của một bữa theo thực đơn của khoa (suất cơm trước, món thường trực sau). */
async function options(admissionId: number, date: string, meal: Meal) {
  const track = await admissionTrack(db, admissionId);
  return (await mealOptions(db, { date, track, meals: [meal] })).get(meal) ?? [];
}
(async () => {
  const today = vnToday();
  const early = new Date(`${addDays(today, -1)}T05:00:00Z`); // 12:00 hôm qua: mọi bữa hôm nay và ngày mai còn mở, chạy lúc nào trong ngày cũng được
  const adms = await db.admission.findMany({ where: { dischargedAt: null }, take: 12, orderBy: { id: "asc" } });
  let n = 0;
  for (const [i, a] of adms.entries()) {
    for (const day of [today, addDays(today, 1)]) {
      for (const meal of ["SANG", "TRUA", "TOI"] as Meal[]) {
        if ((i + n) % 5 === 4) { n++; continue; }
        const items = await options(a.id, day, meal);
        if (!items.length) { n++; continue; }
        // Trưa, tối phần lớn chọn suất cơm (vài người gọi món thay suất cơm, vài người đổi gạo lứt, sữa chua).
        const dish = (meal === "SANG" || (i + n) % 4 ? items[meal === "SANG" ? (i + n) % items.length : 0] : items[1 + ((i + n) % (items.length - 1))]) ?? items[0];
        const choices = dish.kind === "MAM" ? [["GAO_LUT"], ["SUA_CHUA"], [], ["GAO_LUT", "SUA_CHUA"], []][(i + n) % 5] : [];
        await saveOrder(db, {
          admissionId: a.id, serviceDate: day, meal, expectedVersion: null,
          patient: { dishId: dish.dishId, choices }, guests: i % 4 === 0 ? [{ dishId: (await guestOptions(day, meal))[0].dishId, quantity: 2 }] : [],
          actor: { channel: "QR" }, now: early,
        });
        n++;
      }
    }
  }
  // Vài tình huống để thử màn điều dưỡng: phiếu cần xem lại, mã bị khóa, sắp ra viện, đã ra viện còn phiếu.
  const [rv, khoa, sap, roi] = [adms[1], adms[2], adms[3], adms[7]];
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
  // Chuỗi thử dài: ghi chú 300 ký tự (bữa tối hôm nay của Bệnh nhân B) và suất khách 1.250.000 đ.
  const longNote = "Người bệnh nuốt khó sau phẫu thuật, xin nấu nhừ, cắt thật nhỏ, không xương, không da, ít dầu mỡ; canh để riêng, không chan vào cơm; giao đúng giờ vì phải uống thuốc ngay sau ăn; nếu hết món đã chọn thì đổi sang cháo trắng, báo điều dưỡng trực trước khi đổi; khay đặt bên trái giường, gần cửa sổ, cảm ơn bếp nhiều.".slice(0, 300);
  const b = adms[1];
  const dinner = b && (await db.mealOrder.findFirst({ where: { admissionId: b.id, serviceDate: new Date(`${today}T00:00:00Z`), meal: "TOI" } }));
  if (dinner) await db.orderLine.updateMany({ where: { orderId: dinner.id, kind: "PATIENT" }, data: { note: longNote } });
  const big = adms[5];
  if (big) {
    const d = (await guestOptions(addDays(today, 1), "TRUA"))[0];
    const cur = await db.mealOrder.findFirst({ where: { admissionId: big.id, serviceDate: new Date(`${addDays(today, 1)}T00:00:00Z`), meal: "TRUA" } });
    if (d) await saveOrder(db, {
      admissionId: big.id, serviceDate: addDays(today, 1), meal: "TRUA", expectedVersion: cur?.version ?? null,
      patient: { dishId: d.dishId }, guests: [{ dishId: d.dishId, quantity: 11 }],
      confirmLargeGuestCount: true, actor: { channel: "QR" }, now: early,
    }).catch((e) => console.warn("Bỏ qua suất khách lớn:", e.message));
  }
  // Phiếu các ngày đã qua trong tuần (từ thứ Hai) cho 30 bệnh nhân, để báo cáo thu khay tuần có số liệu.
  const past = await db.admission.findMany({ where: { dischargedAt: null }, take: 30, orderBy: { id: "asc" } });
  for (let day = mondayOf(today); day < today; day = addDays(day, 1)) {
    const at = new Date(`${addDays(day, -1)}T05:00:00Z`);
    for (const [i, a] of past.entries()) {
      for (const [k, meal] of (["SANG", "TRUA", "TOI"] as Meal[]).entries()) {
        const items = await options(a.id, day, meal);
        if (!items.length || (i + k) % 7 === 6) continue;
        await saveOrder(db, {
          admissionId: a.id, serviceDate: day, meal, expectedVersion: null,
          patient: { dishId: items[(i * 3 + k) % items.length].dishId }, actor: { channel: "QR" }, now: at,
        }).catch(() => undefined); // đã có phiếu (chạy lại) thì bỏ qua
      }
    }
  }
  // Thu khay và đánh giá mock cho các bữa đã phát: món cá kho, cháo hay bị bỏ thừa hơn.
  const served = (await db.mealOrder.findMany({
    where: { status: "OPEN", serviceDate: { gte: new Date(`${mondayOf(today)}T00:00:00Z`), lte: new Date(`${today}T00:00:00Z`) } },
    include: { lines: { where: { kind: "PATIENT" }, include: { dish: true } } },
  })).filter((o) => o.lines.length && isServed(o.serviceDate.toISOString().slice(0, 10), o.meal, new Date()));
  const reasonsFor: Record<string, string[]> = { "Suất cơm": ["KHAU_VI"], "Cháo sườn": ["NHAT"], "Cháo thịt lợn": ["NHAT"], "Phở bò": ["IT_THIT"] };
  const comments = ["Cháo hơi nhạt, xin thêm muối riêng", "Cơm mềm, vừa ăn", "Cá nhiều xương, người già khó ăn", "Giao đúng giờ, còn nóng", "Phở ngon", "Canh hơi nguội"];
  // Giao suất (PVP-06): bữa đã phát coi như đã giao, trừ bữa vừa phát gần nhất để còn việc trên màn Giao suất.
  const last = lastServedMeal(new Date());
  let c = 0;
  for (const o of served) {
    const date = o.serviceDate.toISOString().slice(0, 10);
    if (date === last.date && o.meal === last.meal) continue;
    await db.mealOrder.update({ where: { id: o.id }, data: { deliveryStatus: "DELIVERED", deliveredAt: serveInstant(date, o.meal) } });
    const r = (o.id * 37) % 100;
    if (r < 12) continue; // chưa ghi mức ăn
    const dish = o.lines[0].dish.name;
    const bad = reasonsFor[dish];
    const level = bad && r < 55 ? (r < 35 ? "HALF" : "LITTLE") : r < 20 ? "HALF" : "ALL";
    await db.trayFeedback.upsert({
      where: { orderId: o.id },
      create: { orderId: o.id, eatenLevel: level, reasons: level === "ALL" ? [] : (bad ?? ["MET"]).slice(0, 1 + (r % 2)) },
      update: {},
    });
    if (r % 3 === 0) {
      const stars = level === "ALL" ? 4 + (r % 2) : 2 + (r % 2);
      await db.mealRating.upsert({
        where: { orderId: o.id },
        create: { orderId: o.id, stars, tags: stars >= 4 ? ["NGON"] : bad?.includes("NHAT") ? ["NHAT"] : ["NGUOI"], comment: r % 6 === 0 ? comments[c++ % comments.length] : null },
        update: {},
      });
    }
  }
  // Một nửa số phòng đã in tờ QR (để thử AD02).
  await db.room.updateMany({ where: { id: { lte: 30 } }, data: { qrPrintedAt: new Date(`${mondayOf(today)}T02:00:00Z`) } });
  console.log("Đã sinh phiếu mock cho", adms.length, "bệnh nhân,", served.length, "khay đã phát");
  await db.$disconnect();
})();
