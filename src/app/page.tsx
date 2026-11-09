import { Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { kitchenSummary, roomsWithoutOrder } from "@/server/orders";
import { vnToday } from "@/server/time";
import { requireStaff } from "@/server/session";
import { StaffBar } from "@/app/_components/staff-bar";

const MEALS: { meal: Meal; label: string }[] = [
  { meal: "SANG", label: "Bữa sáng" },
  { meal: "TRUA", label: "Bữa trưa" },
  { meal: "TOI", label: "Bữa tối" },
];

async function TodayStatus() {
  await connection();
  await requireStaff();
  const today = vnToday();
  const rows = await Promise.all(
    MEALS.map(async ({ meal, label }) => {
      const [summary, missing] = await Promise.all([
        kitchenSummary(db, { serviceDate: today, meal }),
        roomsWithoutOrder(db, { serviceDate: today, meal }),
      ]);
      return { label, summary, missing: missing.length };
    }),
  );
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">Hôm nay, {today}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        {rows.map(({ label, summary, missing }) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-4">
            <p className="font-semibold">{label}</p>
            <p className="mt-2 text-sm">
              Đã đặt {summary.roomsOrdered}/{summary.openAdmissions} phòng
            </p>
            <p className="text-sm">
              {summary.totalPatient} suất bệnh nhân, {summary.totalGuest} suất khách
            </p>
            <p className="text-sm text-muted">Chưa đặt: {missing} phòng</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-6">
      <Suspense fallback={<div className="h-9" />}>
        <StaffBar />
      </Suspense>
      <h1 className="mt-6 text-2xl font-semibold">Đặt suất ăn bệnh nhân</h1>
      <p className="mt-2 text-muted">
        Giai đoạn 1, dữ liệu mock. Đã có: thực đơn tuần và danh mục món (bếp), nhập viện và ra viện (điều dưỡng). Trang QR cho người nhà và tablet PVP làm ở tuần 3 và 4.
      </p>
      <Suspense fallback={<p className="mt-8 text-muted">Đang tải số liệu hôm nay…</p>}>
        <TodayStatus />
      </Suspense>
    </main>
  );
}
