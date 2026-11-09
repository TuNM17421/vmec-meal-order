import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/server/db";
import { getWeekMenu } from "@/server/menu";
import { requireStaff } from "@/server/session";
import { addDays, labelDay, mondayOf, vnToday } from "@/server/time";
import { StaffBar } from "@/app/_components/staff-bar";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { addMenuItemAction, copyPreviousWeekAction, importMenuAction, removeMenuItemAction } from "../actions";

export const metadata: Metadata = { title: "Thực đơn tuần · Đặt suất ăn" };

export default function MenuPage({ searchParams }: PageProps<"/bep/thuc-don">) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
      <Suspense fallback={<div className="h-9" />}>
        <StaffBar area="kitchen" />
      </Suspense>
      <h1 className="mt-6 text-2xl font-semibold">Thực đơn tuần</h1>
      <Suspense fallback={<p className="mt-6 text-zinc-500">Đang tải thực đơn…</p>}>
        <Week searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Week({ searchParams }: { searchParams: PageProps<"/bep/thuc-don">["searchParams"] }) {
  await requireStaff("kitchen");
  const { tuan } = await searchParams;
  const raw = typeof tuan === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tuan) ? tuan : vnToday();
  const monday = mondayOf(raw);
  const thisMonday = mondayOf(vnToday());
  const [menu, dishes] = await Promise.all([
    getWeekMenu(db, { monday }),
    db.dish.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
  ]);

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <Link href={`/bep/thuc-don?tuan=${addDays(monday, -7)}`} className="rounded-lg border border-zinc-300 px-3 py-1.5 dark:border-zinc-700">
          ← Tuần trước
        </Link>
        <span className="font-medium">
          {labelDay(monday)} – {labelDay(addDays(monday, 6))}
          {monday === thisMonday && " (tuần này)"}
        </span>
        <Link href={`/bep/thuc-don?tuan=${addDays(monday, 7)}`} className="rounded-lg border border-zinc-300 px-3 py-1.5 dark:border-zinc-700">
          Tuần sau →
        </Link>
        {monday !== thisMonday && (
          <Link href="/bep/thuc-don" className="underline underline-offset-4">
            Về tuần này
          </Link>
        )}
      </div>

      <section className="mt-4 grid gap-4 rounded-xl border border-zinc-200 p-4 sm:grid-cols-2 dark:border-zinc-800">
        <div>
          <h2 className="font-semibold">Nhập từ Excel</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Mỗi dòng một món, ba cột Ngày, Bữa, Món. Bữa nào có trong file sẽ được thay bằng đúng danh sách trong file; bữa
            không có giữ nguyên. Có một dòng lỗi thì không áp dụng dòng nào.
          </p>
          <a href={`/bep/thuc-don/mau?tuan=${monday}`} className="mt-2 inline-block text-sm underline underline-offset-4">
            Tải file mẫu tuần này (điền sẵn thực đơn hiện có)
          </a>
          <ActionForm action={importMenuAction} className="mt-3 flex flex-wrap items-center gap-2">
            <input
              type="file"
              name="file"
              required
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="text-sm"
            />
            <SubmitButton pendingText="Đang nhập…">Nhập file</SubmitButton>
          </ActionForm>
        </div>
        <div>
          <h2 className="font-semibold">Chép tuần trước</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Thêm các món của tuần {labelDay(addDays(monday, -7))} vào đúng thứ và bữa của tuần này. Không xóa món đang có, bỏ
            qua bữa đã chốt.
          </p>
          <ActionForm action={copyPreviousWeekAction} className="mt-3 flex flex-wrap items-center gap-2">
            <input type="hidden" name="monday" value={monday} />
            <SubmitButton variant="secondary" pendingText="Đang chép…">
              Chép thực đơn tuần trước
            </SubmitButton>
          </ActionForm>
        </div>
      </section>

      <div className="mt-6 flex flex-col gap-4">
        {menu.days.map((day) => (
          <section key={day.date} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
            <h2 className="font-semibold">
              {day.label}
              {day.date === vnToday() && <span className="ml-2 text-sm font-normal text-zinc-500">hôm nay</span>}
            </h2>
            <div className="mt-3 grid gap-4 md:grid-cols-3">
              {day.meals.map((m) => {
                const onMenu = new Set(m.dishes.map((d) => d.dishId));
                const addable = dishes.filter((d) => !onMenu.has(d.id));
                return (
                  <div key={m.meal}>
                    <p className="text-sm font-medium">
                      Bữa {m.label.toLowerCase()}
                      {m.locked && (
                        <span className="ml-2 rounded bg-zinc-200 px-1.5 py-0.5 text-xs dark:bg-zinc-800">Đã chốt</span>
                      )}
                    </p>
                    {m.dishes.length === 0 && <p className="mt-1 text-sm text-amber-700">Chưa có món</p>}
                    <ul className="mt-1 flex flex-col gap-1">
                      {m.dishes.map((d) => (
                        <li key={d.dishId}>
                          <ActionForm action={removeMenuItemAction} className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="flex-1">
                              {d.name}
                              {d.orders > 0 && <span className="ml-1 text-zinc-500">({d.orders} phiếu)</span>}
                            </span>
                            {!m.locked && (
                              <>
                                <input type="hidden" name="serviceDate" value={day.date} />
                                <input type="hidden" name="meal" value={m.meal} />
                                <input type="hidden" name="dishId" value={d.dishId} />
                                <button type="submit" className="text-xs text-red-700 underline-offset-4 hover:underline dark:text-red-400">
                                  Bỏ
                                </button>
                              </>
                            )}
                          </ActionForm>
                        </li>
                      ))}
                    </ul>
                    {!m.locked && addable.length > 0 && (
                      <ActionForm action={addMenuItemAction} className="mt-2 flex flex-wrap gap-2">
                        <input type="hidden" name="serviceDate" value={day.date} />
                        <input type="hidden" name="meal" value={m.meal} />
                        <select
                          name="dishId"
                          required
                          defaultValue=""
                          aria-label={`Thêm món bữa ${m.label.toLowerCase()} ${day.label}`}
                          className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                        >
                          <option value="" disabled>
                            Thêm món…
                          </option>
                          {addable.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                        <SubmitButton variant="secondary">Thêm</SubmitButton>
                      </ActionForm>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
