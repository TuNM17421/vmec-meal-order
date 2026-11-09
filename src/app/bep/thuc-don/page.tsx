import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/server/db";
import { getWeekMenu } from "@/server/menu";
import { requireStaff } from "@/server/session";
import { addDays, labelDay, mondayOf, shortDay, vnToday } from "@/server/time";
import { StaffBar } from "@/app/_components/staff-bar";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { field, linkBtn } from "@/app/_components/ui";
import { addMenuItemAction, copyPreviousWeekAction, removeMenuItemAction } from "../actions";
import { ImportPanel } from "./import-panel";

export const metadata: Metadata = { title: "Thực đơn tuần · Đặt suất ăn" };

export default function MenuPage({ searchParams }: PageProps<"/bep/thuc-don">) {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
      <Suspense fallback={<div className="h-9" />}>
        <StaffBar area="kitchen" />
      </Suspense>
      <Suspense fallback={<p className="mt-6 text-muted">Đang tải thực đơn…</p>}>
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
  const today = vnToday();
  const thisMonday = mondayOf(today);
  const [menu, dishes] = await Promise.all([
    getWeekMenu(db, { monday }),
    db.dish.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
  ]);

  return (
    <>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            Thực đơn {monday.slice(8, 10)}/{monday.slice(5, 7)} đến {addDays(monday, 6).slice(8, 10)}/{addDays(monday, 6).slice(5, 7)}
          </h1>
          <p className="text-[15px] text-muted">
            {monday === thisMonday ? "Tuần này" : monday > thisMonday ? "Tuần tới" : "Tuần đã qua"} · thường lệ sáng 3, trưa 4,
            tối 4 món
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/bep/thuc-don?tuan=${addDays(monday, -7)}`} className={linkBtn}>
            ← Tuần trước
          </Link>
          {monday !== thisMonday && (
            <Link href="/bep/thuc-don" className={linkBtn}>
              Tuần này
            </Link>
          )}
          <Link href={`/bep/thuc-don?tuan=${addDays(monday, 7)}`} className={linkBtn}>
            Tuần sau →
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_300px]">
        <ImportPanel templateHref={`/bep/thuc-don/mau?tuan=${monday}`} />
        <section className="self-start rounded-xl border border-line bg-surface p-5">
          <h2 className="text-lg font-semibold">Chép tuần trước</h2>
          <p className="mt-1 text-sm text-muted">
            Thêm món của tuần {labelDay(addDays(monday, -7)).replace("Thứ Hai ", "")} vào đúng thứ và bữa. Không xóa món
            đang có, bỏ qua bữa đã chốt.
          </p>
          <ActionForm action={copyPreviousWeekAction} className="mt-3 flex flex-wrap items-center gap-2">
            <input type="hidden" name="monday" value={monday} />
            <SubmitButton variant="secondary" pendingText="Đang chép…">
              Chép thực đơn tuần trước
            </SubmitButton>
          </ActionForm>
        </section>
      </div>

      <div className="mt-6 flex flex-col gap-3">
        {menu.days.map((day) => (
          <section key={day.date} className="grid gap-4 rounded-xl border border-line bg-surface p-4 md:grid-cols-[110px_1fr_1fr_1fr]">
            <h2 className="font-semibold">
              {shortDay(day.date)}
              {day.date === today && <span className="block text-sm font-normal text-primary">Hôm nay</span>}
            </h2>
            {day.meals.map((m) => {
              const onMenu = new Set(m.dishes.map((d) => d.dishId));
              const addable = dishes.filter((d) => !onMenu.has(d.id));
              const over = m.dishes.length > m.usualMax;
              return (
                <div key={m.meal} className={`rounded-lg p-2 ${m.locked ? "bg-soft" : over ? "bg-warn-soft" : ""}`}>
                  <p className="flex items-center gap-2 text-sm font-semibold text-muted">
                    {m.label}
                    {m.locked && <span className="rounded bg-surface px-1.5 text-xs">Đã chốt</span>}
                    {over && !m.locked && <span className="text-xs text-warn">{m.dishes.length}/{m.usualMax} món</span>}
                  </p>
                  {m.dishes.length === 0 && <p className="mt-1 text-sm text-warn">Chưa có món</p>}
                  <ul className="mt-1 flex flex-col">
                    {m.dishes.map((d) => (
                      <li key={d.dishId}>
                        <ActionForm action={removeMenuItemAction} className="flex flex-wrap items-center gap-2 text-[15px]">
                          <span className="flex-1 py-1">
                            {d.name}
                            {d.orders > 0 && <span className="ml-1 text-sm text-muted">· {d.orders} phiếu</span>}
                          </span>
                          {!m.locked && (
                            <>
                              <input type="hidden" name="serviceDate" value={day.date} />
                              <input type="hidden" name="meal" value={m.meal} />
                              <input type="hidden" name="dishId" value={d.dishId} />
                              <button
                                type="submit"
                                aria-label={`Bỏ ${d.name}`}
                                className="min-h-9 rounded px-2 text-sm text-muted hover:bg-soft hover:text-ink"
                              >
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
                        className={`${field} min-w-0 flex-1`}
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
          </section>
        ))}
      </div>
    </>
  );
}
