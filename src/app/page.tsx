import { Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { kitchenSummary, roomsWithoutOrder } from "@/server/orders";
import { vnToday } from "@/server/time";

const MEALS: { meal: Meal; label: string }[] = [
  { meal: "SANG", label: "Bữa sáng" },
  { meal: "TRUA", label: "Bữa trưa" },
  { meal: "TOI", label: "Bữa tối" },
];

async function TodayStatus() {
  await connection();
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
          <div key={label} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <p className="font-semibold">{label}</p>
            <p className="mt-2 text-sm">
              Đã đặt {summary.roomsOrdered}/{summary.openAdmissions} phòng
            </p>
            <p className="text-sm">
              {summary.totalPatient} suất bệnh nhân, {summary.totalGuest} suất khách
            </p>
            <p className="text-sm text-zinc-500">Chưa đặt: {missing} phòng</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-10">
      <h1 className="text-2xl font-semibold">Đặt suất ăn bệnh nhân</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">
        Giai đoạn 1, dữ liệu mock. Các màn hình theo vai trò sẽ được thêm dần theo kế hoạch.
      </p>
      <Suspense fallback={<p className="mt-8 text-zinc-500">Đang tải số liệu hôm nay…</p>}>
        <TodayStatus />
      </Suspense>
    </main>
  );
}
