import { Seg } from "@/app/[lang]/_components/seg";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import type { Meal, MenuTrack } from "@prisma/client";
import { standsAt } from "@/server/options";
import { getWeekMenu, type WeekMenu } from "@/server/menu";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";
import { requireStaff } from "@/server/session";
import { addDays, mondayOf, shortDay, vnToday } from "@/server/time";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { ActionForm, NoticeArea, SubmitButton } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { categoryText } from "../categories";
import { addMenuItemAction, copyPreviousWeekAction, removeMenuItemAction } from "../actions";
import { DetailsDismiss } from "@/app/[lang]/_components/details-dismiss";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Thực đơn tuần · Bếp") };
}

/** BEP03: sửa tay thực đơn tuần. Hàng là ngày, cột là bữa; bữa đã chốt không sửa được. */
export default function MenuPage({ searchParams }: PageProps<"/[lang]/kitchen/menus">) {
  return (
    <>
      <Suspense fallback={<StaffBarSkeleton />}>
        <StaffBar area="kitchen" />
      </Suspense>
      <NoticeArea undo={addMenuItemAction}>
        <Suspense fallback={<div className="p-8"><CardSkeleton rows={3} /></div>}>
          <Week searchParams={searchParams} />
        </Suspense>
      </NoticeArea>
    </>
  );
}

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

async function Week({ searchParams }: { searchParams: PageProps<"/[lang]/kitchen/menus">["searchParams"] }) {
  await connection();
  await requireStaff("kitchen");
  const t = await getExtracted();
  const { week: tuan, track: loai } = await searchParams;
  const track: MenuTrack = loai === "postpartum" ? "O_CU" : "CHUNG";
  const q = track === "O_CU" ? "&track=postpartum" : "";
  const raw = typeof tuan === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tuan) ? tuan : vnToday();
  const monday = mondayOf(raw);
  const thisMonday = mondayOf(vnToday());
  const [menu, dishes, standing] = await Promise.all([
    getWeekMenu(db, { monday, track }),
    db.dish.findMany({ where: { mamTrack: null }, orderBy: [{ category: "asc" }, { name: "asc" }] }),
    db.dish.findMany({ where: { standingMeals: { isEmpty: false } }, orderBy: { name: "asc" } }),
  ]);
  const when = monday === thisMonday ? t("Tuần này") : monday > thisMonday ? t("Tuần tới") : t("Tuần đã qua");

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-8 py-4">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-2xl font-semibold">{t("Thực đơn tuần")}</h1>
          <span className="meta">{when} · {t("sáng chọn 1 món, trưa và tối là thành phần của suất cơm · sửa xong lưu ngay")}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Seg as="nav" aria-label={t("Loại thực đơn")} className="flex seg">
            {(
              [
                ["CHUNG", t("Chung"), ""],
                ["O_CU", t("Ở cữ"), "&track=postpartum"],
              ] as const
            ).map(([k, label, qs]) => (
              <Link
                key={k}
                href={`/kitchen/menus?week=${monday}${qs}`}
                aria-current={k === track ? "page" : undefined}
                className={`flex min-h-10 items-center rounded-lg px-3.5 text-base font-semibold no-underline ${k === track ? "bg-surface text-ink shadow-thumb" : "text-muted"}`}
              >
                {label}
              </Link>
            ))}
          </Seg>
          <Link href={`/kitchen/menus?week=${addDays(monday, -7)}${q}`} aria-label={t("Tuần trước")} className="btn btn-ghost min-h-12 w-12 px-0">
            <Icon name="left" />
          </Link>
          <span className="num min-w-[140px] text-center text-lg font-semibold">
            {t("{from} đến {to}", { from: dm(monday), to: dm(addDays(monday, 6)) })}
          </span>
          <Link href={`/kitchen/menus?week=${addDays(monday, 7)}${q}`} aria-label={t("Tuần sau")} className="btn btn-ghost min-h-12 w-12 px-0">
            <Icon name="right" />
          </Link>
          {monday !== thisMonday && (
            <Link href={`/kitchen/menus?week=${thisMonday}${q}`} className="btn btn-ghost btn-sm min-h-12 no-underline">
              {t("Tuần này")}
            </Link>
          )}
          <ActionForm action={copyPreviousWeekAction} notice="page">
            <input type="hidden" name="monday" value={monday} />
            <input type="hidden" name="track" value={track} />
            <SubmitButton variant="secondary" pendingText={t("Đang chép…")} className="btn-sm min-h-12">
              {t("Chép tuần trước")}
            </SubmitButton>
          </ActionForm>
          <Link href={`/kitchen/menus/publish?week=${monday}`} className="btn btn-pri btn-sm min-h-12 no-underline">
            <Icon name="upload" size={20} />
            {t("Đăng từ Excel")}
          </Link>
        </div>
      </div>
      <div className="overflow-x-auto px-[26px] pt-3 pb-5">
        <Grid menu={menu} dishes={dishes} />
        <p className="meta px-2 pt-1.5">{t("Bữa đã chốt không sửa được · bỏ món đã có người chọn thì phiếu đó được đánh dấu để chọn lại")}</p>
        {standing.length > 0 && <StandingList standing={standing} />}
      </div>
    </div>
  );
}

type Dish = { id: number; name: string; category: string };

async function Grid({ menu, dishes }: { menu: WeekMenu; dishes: Dish[] }) {
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  return (
    // Máy tính bảng (dọc 768px, ngang 1024px) vẫn thấy đủ 3 bữa không phải cuộn ngang; chỉ điện thoại mới cuộn.
    <table className="w-full min-w-[600px] border-separate border-spacing-1.5 xl:min-w-[960px]">
      <thead>
        <tr>
          <th className="w-24" />
          {menu.days[0].meals.map((m) => (
            <th key={m.meal} scope="col" className="px-2 text-left text-sm font-semibold text-muted">
              {mt.name(m.meal)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {menu.days.map((day) => (
          <tr key={day.date}>
            <th scope="row" className="num w-24 px-1.5 py-2.5 text-left align-top text-base font-bold">
              {shortDay(day.date, locale)}
            </th>
            {day.meals.map((slot) => {
              const over = slot.dishes.length > slot.usualMax;
              return (
                <td
                  key={slot.meal}
                  className={`rounded-xl border border-line p-2 align-top ${slot.locked ? "bg-soft text-muted" : "bg-surface"} ${
                    over && !slot.locked ? "shadow-[inset_0_0_0_2px_var(--color-d-dtd)]" : ""
                  }`}
                >
                  {slot.tray && (slot.dishes.length > 0 || slot.trayOrders > 0) && (
                    <span className="meta mb-1 block text-xs">{t("Suất cơm")}{slot.trayOrders ? ` · ${t("{n, plural, other {# phiếu}}", { n: slot.trayOrders })}` : ""}</span>
                  )}
                  <div className="flex flex-col gap-1">
                    {slot.dishes.map((d) =>
                      slot.locked ? (
                        <span key={d.dishId} className="flex min-h-11 items-center rounded-lg bg-ground px-2.5 py-1.5 text-sm leading-snug font-medium [overflow-wrap:anywhere]">
                          {d.name}
                        </span>
                      ) : (
                        <ActionForm
                          key={d.dishId}
                          action={removeMenuItemAction}
                          notice="page"
                          confirm={
                            d.orders
                              ? {
                                  title: t("Bỏ {dish} khỏi {meal} {date}?", { dish: d.name, meal: mt.title(slot.meal).toLowerCase(), date: dm(day.date) }),
                                  body: <span className="text-lg">{t("{n, plural, other {# phiếu}} đã chọn món này sẽ được đánh dấu để PVP hỏi lại.", { n: d.orders })}</span>,
                                  confirmLabel: t("Bỏ món"),
                                }
                              : undefined
                          }
                          className="flex min-h-11 items-center gap-1 rounded-lg bg-ground py-1 pr-0.5 pl-2.5 text-sm leading-snug font-medium"
                        >
                          <input type="hidden" name="serviceDate" value={day.date} />
                          <input type="hidden" name="meal" value={slot.meal} />
                          <input type="hidden" name="track" value={menu.track} />
                          <input type="hidden" name="dishId" value={d.dishId} />
                          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                            {d.name}
                            {d.orders > 0 && <span className="num text-muted"> · {t("{n, plural, other {# phiếu}}", { n: d.orders })}</span>}
                          </span>
                          <button type="submit" aria-label={t("Bỏ {name}", { name: d.name })} className="flex size-11 flex-none items-center justify-center rounded-md text-xl text-muted hover:bg-line">
                            ×
                          </button>
                        </ActionForm>
                      ),
                    )}
                    {!slot.locked && <AddDish date={day.date} meal={slot.meal} track={menu.track} dishes={dishes.filter((x) => !slot.dishes.some((d) => d.dishId === x.id))} />}
                  </div>
                  {slot.locked && (
                    <span className="mt-1 inline-flex items-center gap-1 text-sm">
                      <Icon name="lock" size={14} />
                      {t("Đã chốt")}
                    </span>
                  )}
                  {over && (
                    <span className="pill pill-warn num mt-1 h-6 text-xs">
                      {t("{n, number}/{max, number} món · nhiều hơn thường lệ", { n: slot.dishes.length, max: slot.usualMax })}
                    </span>
                  )}
                  {!slot.dishes.length && !slot.locked && <span className="meta block pt-1">{t("Chưa có món")}</span>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}


async function AddDish({ date, meal, track, dishes }: { date: string; meal: string; track: MenuTrack; dishes: Dish[] }) {
  if (!dishes.length) return null;
  const t = await getExtracted();
  const locale = await getLocale();
  return (
    <details className="relative">
      <DetailsDismiss />
      <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-lg border-[1.5px] border-dashed border-primary bg-surface px-2.5 text-sm font-semibold text-primary-hover [&::-webkit-details-marker]:hidden">
        + {t("Thêm món")}
      </summary>
      <ActionForm
        action={addMenuItemAction}
        notice="page"
        className="card absolute top-9 left-0 z-20 flex max-h-80 w-64 flex-col overflow-y-auto p-1.5 shadow-pop"
      >
        <input type="hidden" name="serviceDate" value={date} />
        <input type="hidden" name="meal" value={meal} />
        <input type="hidden" name="track" value={track} />
        {dishes.map((d) => (
          <button
            key={d.id}
            type="submit"
            name="dishId"
            value={d.id}
            className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 text-left text-base hover:bg-soft"
          >
            {d.name}
            <span className="meta text-xs">{categoryText(locale, d.category)}</span>
          </button>
        ))}
      </ActionForm>
    </details>
  );
}

/** Món luôn có: danh sách ngắn theo bữa, mở ra xem đủ. Trưa và tối giống nhau thì gộp một dòng. */
async function StandingList({ standing }: { standing: { id: number; name: string; category: string; standingMeals: Meal[] }[] }) {
  const t = await getExtracted();
  const mt = await getMealText();
  const rows: { label: string; names: string[] }[] = [];
  for (const m of ["SANG", "TRUA", "TOI"] as const) {
    const names = standing.filter((d) => standsAt(d, m)).map((d) => d.name);
    if (!names.length) continue;
    const same = rows.find((r) => r.names.join("|") === names.join("|"));
    if (same) same.label += `, ${mt.name(m).toLowerCase()}`;
    else rows.push({ label: mt.name(m), names });
  }
  return (
    <details className="more px-2 pt-3">
      <summary>
        {t("Món luôn có")} · {rows.map((r) => `${r.label} ${t("{n, plural, other {# món}}", { n: r.names.length })}`).join(" · ")} <span className="meta font-normal">({t("sửa ở Danh mục món")})</span>
      </summary>
      <div className="body flex flex-col gap-1.5">
        {rows.map((r) => (
          <p key={r.label} className="text-base">
            <b>{r.label}:</b> {r.names.join(", ")}
          </p>
        ))}
      </div>
    </details>
  );
}
