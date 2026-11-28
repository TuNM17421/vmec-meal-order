import type { Metadata } from "next";
import Link from "next/link";
import { Fragment, Suspense } from "react";
import { connection } from "next/server";
import type { Meal } from "@prisma/client";
import { db } from "@/server/db";
import { nextOpenMeal } from "@/server/dashboard";
import { kitchenBoard } from "@/server/rounds";
import { requireStaff } from "@/server/session";
import { addDays, toServiceDate, vnTime, vnToday, weekdayName } from "@/server/time";
import { getExtracted, getLocale } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";
import { tr } from "@/i18n/server-text";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { dietStyle } from "@/app/[lang]/_components/diet";
import { Icon } from "@/app/[lang]/_components/icons";
import { AnimatedList } from "@/app/[lang]/_components/motion";
import { BoardControls } from "./board-controls";
import { BoardTabs } from "./board-tabs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Bảng điều phối · Bếp") };
}

const MEAL_KEYS = ["SANG", "TRUA", "TOI"] as const;

/** "30/11/2026" */
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * BEP01: bảng điều phối của bếp, tách theo tác vụ. Trên cùng là ngày/bữa, giờ chốt và bốn số tổng;
 * dưới là bốn tab: Nấu món (tổng theo món), Chưa đặt, Kiêng khem & ghi chú, Đổi sau chốt.
 */
export default function BoardPage({ searchParams }: PageProps<"/[lang]/kitchen/board">) {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="p-8">
            <CardSkeleton rows={4} />
          </div>
        </>
      }
    >
      <Board searchParams={searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function Board({ searchParams }: Pick<PageProps<"/[lang]/kitchen/board">, "searchParams">) {
  await connection();
  await requireStaff("kitchen");
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const x = (s: string) => tr(locale, s);
  const sp = await searchParams;
  const today = vnToday();
  const next = await nextOpenMeal(db);
  const rawDate = one(sp.date);
  const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : (next?.serviceDate ?? today);
  const meal: Meal = MEAL_KEYS.find((m) => m === one(sp.meal)) ?? (date === next?.serviceDate ? next.meal : "SANG");
  const [b, range, menuHere] = await Promise.all([
    kitchenBoard(db, { date, meal }),
    db.menuItem.aggregate({
      _min: { serviceDate: true },
      _max: { serviceDate: true },
    }),
    db.menuItem.count({ where: { serviceDate: toServiceDate(date), meal } }),
  ]);
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : undefined);
  const menuMax = iso(range._max.serviceDate);

  // Ô chọn ngày: từ 3 ngày trước đến hết thực đơn đã đăng (tối đa 2 tuần tới), kèm trạng thái đặt của bữa đang xem.
  const from = addDays(today, -3);
  const limit = addDays(today, 14);
  const to = menuMax && menuMax < limit ? (menuMax > today ? menuMax : today) : limit;
  const list: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) list.push(d);
  if (!list.includes(date)) list.push(date);
  list.sort();
  const span = {
    gte: toServiceDate(list[0]),
    lte: toServiceDate(list[list.length - 1]),
  };
  const [orderCounts, menuDays] = await Promise.all([
    db.mealOrder.groupBy({
      by: ["serviceDate"],
      where: { meal, status: "OPEN", serviceDate: span },
      _count: { _all: true },
    }),
    db.menuItem.groupBy({
      by: ["serviceDate"],
      where: { meal, serviceDate: span },
    }),
  ]);
  const ordersOn = new Map(orderCounts.map((r) => [iso(r.serviceDate)!, r._count._all]));
  const hasMenu = new Set(menuDays.map((r) => iso(r.serviceDate)!));
  const dayStatus = (d: string) => {
    const n = ordersOn.get(d) ?? 0;
    if (!n && !hasMenu.has(d)) return t("Chưa có thực đơn");
    if (!n) return t("Chưa đặt");
    return n >= b.openAdmissions ? t("Đủ đơn") : t("Một phần");
  };
  const days = list.map((d) => ({
    value: d,
    label: `${dmy(d)} · ${d === today ? t("Hôm nay") : weekdayName(d, locale)} · ${dayStatus(d)}`,
  }));

  const now = new Date();
  const mins = Math.round((b.cutoffAt.getTime() - now.getTime()) / 60000);
  const left =
    mins >= 60
      ? t("{h, number} giờ {m, number} phút", {
          h: Math.floor(mins / 60),
          m: mins % 60,
        })
      : t("{m, number} phút", { m: mins });
  const total = b.totalPatient + b.totalGuest;
  const missing = b.unordered.length;

  // Cảnh báo trùng kiêng (clash: chắc chắn theo thẻ món, maybe: AI gợi ý) chỉ có khi kitchenBoard trả về; chưa có thì coi như không cảnh báo.
  const noteRows = b.notes.map((n) => {
    const f = n as typeof n & { clash?: string[]; maybe?: string[] };
    return { ...n, clash: f.clash ?? [], maybe: f.maybe ?? [] };
  });
  // Lưu ý kiêng theo món, theo thứ tự bảng Tổng theo món; trong món xếp theo phòng. summary: số suất của từng nhãn, nhiều trước.
  const order = new Map(b.dishes.map((d, i) => [d.name, i]));
  const noteGroups = [...Map.groupBy(noteRows, (n) => n.dish)]
    .map(([dish, rows]) => {
      const count = new Map<string, number>();
      for (const r of rows) for (const tag of r.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
      return {
        dish,
        rows,
        clash: rows.filter((r) => r.clash.length).length,
        maybe: rows.filter((r) => !r.clash.length && r.maybe.length).length,
        summary: [...count].sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0], "vi")),
      };
    })
    .sort((p, q) => (order.get(p.dish) ?? 99) - (order.get(q.dish) ?? 99));
  const clashCount = noteRows.filter((n) => n.clash.length).length;
  const maybeCount = noteRows.filter((n) => !n.clash.length && n.maybe.length).length;

  // Phòng chưa đặt theo khoa: khoa nhiều phòng thiếu lên trước để quét nhanh.
  const missingByDept = [...Map.groupBy(b.unordered, (u) => u.department)].sort((p, q) => q[1].length - p[1].length || p[0].localeCompare(q[0], "vi"));

  const th = "border-b-2 border-line px-3 py-2.5 font-semibold sm:px-4";
  const cell = (joined: boolean) => `${joined ? "" : "border-b border-line "}px-3 py-3 align-top sm:px-4`;

  const cook = (
    <div className="flex flex-col gap-4">
      {missing === 0 && b.openAdmissions > 0 && (
        <p className="flex items-center gap-2 text-lg font-semibold text-ok">
          <Icon name="check" size={22} />
          {t("Đủ đơn: {n, number}/{of, number} phòng đã đặt", {
            n: b.roomsOrdered,
            of: b.openAdmissions,
          })}
        </p>
      )}

      <section className="card min-w-0" aria-labelledby="cook-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4 pb-2 sm:px-6">
          <h2 id="cook-title" className="text-2xl font-bold">
            {t("Tổng theo món")}
          </h2>
          <span className="meta">{t("Đơn vị: suất")}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="num w-full border-collapse">
            <thead>
              <tr className="text-base text-muted">
                <th scope="col" className={`${th} text-left`}>
                  {t("Món / lựa chọn")}
                </th>
                <th scope="col" className={`${th} w-[1%] text-right whitespace-nowrap`}>
                  <abbr title={t("Bệnh nhân")} className="no-underline sm:hidden">
                    {t("BN")}
                  </abbr>
                  <span className="hidden sm:inline">{t("Bệnh nhân")}</span>
                </th>
                <th scope="col" className={`${th} w-[1%] text-right whitespace-nowrap`}>
                  {t("Khách")}
                </th>
                <th scope="col" className={`${th} w-[1%] text-right whitespace-nowrap`}>
                  {t("Tổng")}
                </th>
              </tr>
            </thead>
            <tbody className="text-xl sm:text-2xl">
              {b.dishes.map((d) => {
                const special = d.diets.filter((v) => v.code !== "BT");
                const hasParts = !!d.parts?.length;
                return (
                  <Fragment key={d.name}>
                    <tr>
                      <th scope="row" className={`${cell(hasParts)} text-left font-semibold [overflow-wrap:anywhere]`}>
                        {x(d.name)}
                        {special.length > 0 && (
                          // Số suất nấu riêng theo chế độ ăn. Không hiện Bình thường: phần còn lại của cột Bệnh nhân là suất thường.
                          <ul aria-label={t("Theo chế độ ăn")} className="mt-1.5 flex flex-wrap gap-1.5 font-normal">
                            {special.map((v) => (
                              <li
                                key={v.code}
                                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-base font-semibold whitespace-nowrap ${dietStyle(v.code).bg} ${dietStyle(v.code).text}`}
                              >
                                <span aria-hidden className={`size-2 flex-none rounded-full ${dietStyle(v.code).bar}`} />
                                {v.name}
                                <b className="num">{v.count}</b>
                              </li>
                            ))}
                          </ul>
                        )}
                      </th>
                      <td className={`${cell(hasParts)} text-right`}>{d.patient}</td>
                      <td className={`${cell(hasParts)} text-right`}>{d.guest}</td>
                      <td className={`${cell(hasParts)} text-right font-bold`}>{d.patient + d.guest}</td>
                    </tr>
                    {hasParts && (
                      // Hàng riêng ngay dưới món, trải hết bề ngang bảng để danh sách thành phần không bị ép trên màn hẹp.
                      <tr>
                        <td colSpan={4} className="border-b border-line px-3 pb-2 text-left sm:px-4">
                          {d.parts && (
                            // Thành phần của suất cơm trong bữa, kèm số phần phải nấu. Đóng mặc định cho bảng gọn; trang in không phụ thuộc.
                            <details className="more group font-normal">
                              <summary className="gap-1.5">
                                <Icon name="down" size={18} className="flex-none transition-transform group-open:rotate-180" />
                                {t("Thành phần & số phần cần chuẩn bị")}
                              </summary>
                              <div className="flex flex-col gap-1 pb-1">
                                <ul className="flex max-w-xl flex-col text-lg">
                                  {d.parts.map((p) => (
                                    <li key={p.name} className="flex justify-between gap-4 border-b border-dashed border-line py-1 last:border-0">
                                      <span className="[overflow-wrap:anywhere]">{x(p.name)}</span>
                                      <b className="num flex-none">
                                        {t("{n, plural, other {# phần}}", {
                                          n: p.count,
                                        })}
                                      </b>
                                    </li>
                                  ))}
                                </ul>
                                <span className="meta">{t("Số phần thành phần không cộng thêm vào tổng số suất.")}</span>
                              </div>
                            </details>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!b.dishes.length && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-lg text-muted">
                    {menuHere ? t("Chưa có phiếu nào cho bữa này") : t("Chưa có thực đơn cho bữa này")}
                  </td>
                </tr>
              )}
            </tbody>
            {b.dishes.length > 0 && (
              <tfoot className="bg-primary-soft text-xl font-bold sm:text-2xl">
                <tr>
                  <th scope="row" className="px-3 py-3 text-left sm:px-4">
                    {t("Cộng số suất")}
                  </th>
                  <td className="px-3 py-3 text-right sm:px-4">{b.totalPatient}</td>
                  <td className="px-3 py-3 text-right sm:px-4">{b.totalGuest}</td>
                  <td className="px-3 py-3 text-right sm:px-4">{total}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {b.choices.length > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-line px-4 py-3 sm:px-6">
            <b className="text-base">{t("Đổi trong suất cơm (người bệnh tự chọn)")}</b>
            {b.choices.map((c) => (
              <div key={c.code} className="flex max-w-xl items-baseline justify-between gap-4 text-lg">
                <span>
                  {x(c.label)} <span className="text-muted">{t("thay {item}", { item: x(c.instead).toLowerCase() })}</span>
                </span>
                <b className="num">{c.count}</b>
              </div>
            ))}
          </div>
        )}
        {b.dishes.some((d) => d.parts?.length) && (
          <p className="meta border-t border-line px-4 py-3 sm:px-6">{t("Thành phần suất cơm là số phần cần chuẩn bị, không cộng thêm vào số suất.")}</p>
        )}
      </section>
    </div>
  );

  const unordered = (
    <section className="card flex flex-col gap-4 px-4 py-5 sm:px-6" aria-labelledby="missing-title">
      <div className="flex flex-col gap-1">
        <h2 id="missing-title" className="text-2xl font-bold">
          {t("Chưa đặt · {n, plural, other {# phòng}}", { n: missing })}
        </h2>
        <span className="meta">
          {t("Phòng đang có người bệnh nhưng chưa có phiếu {meal} {date}", {
            meal: mt.title(meal).toLowerCase(),
            date: dmy(date),
          })}
        </span>
      </div>
      {missingByDept.map(([dept, rooms]) => (
        <section key={dept} aria-label={dept} className="flex flex-col gap-2">
          <h3 className="flex items-baseline justify-between gap-3 border-b-2 border-line pb-1.5 text-lg font-bold">
            {dept}
            <span className="num text-base font-semibold text-muted">{t("{n, plural, other {# phòng}}", { n: rooms.length })}</span>
          </h3>
          <ul className="grid grid-cols-2 gap-x-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {rooms.map((u) => (
              <li key={u.roomCode} className="flex flex-col border-b border-line py-2">
                <b className="num text-xl">{u.roomCode}</b>
                <span className="text-base text-muted">{t("Chưa có phiếu")}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {missing === 0 && <p className="text-lg text-muted">{b.openAdmissions ? t("Phòng nào cũng đã đặt") : t("Không có phòng nào đang có người bệnh")}</p>}
    </section>
  );

  const notes = (
    <section className="card flex flex-col gap-3 px-4 py-5 sm:px-6" aria-labelledby="notes-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="notes-title" className="text-2xl font-bold">
          {t("Kiêng khem & ghi chú · {n, plural, other {# suất}}", {
            n: noteRows.length,
          })}
        </h2>
        {noteRows.length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            {clashCount > 0 && (
              <span className="pill pill-off gap-1.5">
                <Icon name="warn" size={16} />
                {t("{n, plural, other {# suất}} trùng kiêng", {
                  n: clashCount,
                })}
              </span>
            )}
            {maybeCount > 0 && (
              <span className="pill pill-warn">
                {t("{n, plural, other {# suất}} cần xác minh (AI gợi ý)", {
                  n: maybeCount,
                })}
              </span>
            )}
          </span>
        )}
      </div>
      {noteRows.length > 0 && <p className="meta">{t("Một suất có thể có nhiều lưu ý. Số suất đếm theo phiếu, không theo số nhãn.")}</p>}
      {/* Nhóm theo món: tên món, tổng từng nhãn; mở ra là từng phòng để chia khay. Món có suất trùng hoặc cần xác minh mở sẵn. */}
      <div className="flex flex-col">
        {noteGroups.map((g) => (
          <details key={g.dish} open={g.clash > 0 || g.maybe > 0 || noteGroups.length === 1} className="group border-b border-line last:border-0">
            <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg py-2.5 focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
              <Icon name="right" size={20} className="flex-none text-muted transition-transform group-open:rotate-90" />
              <b className="min-w-0 flex-1 text-lg leading-7 [overflow-wrap:anywhere]">{x(g.dish)}</b>
              {g.clash > 0 && <span className="pill pill-off">{t("{n, number} trùng kiêng", { n: g.clash })}</span>}
              {g.maybe > 0 && <span className="pill pill-warn">{t("{n, number} cần xác minh", { n: g.maybe })}</span>}
              <span className="num flex-none text-base text-muted">{t("{n, plural, other {# suất}}", { n: g.rows.length })}</span>
              {g.summary.length > 0 && (
                <span className="flex basis-full flex-wrap gap-1.5 pl-8">
                  {g.summary.map(([tag, n]) => (
                    <span key={tag} className="pill gap-1.5 bg-soft text-ink">
                      {x(tag)}
                      <b className="num">{n}</b>
                    </span>
                  ))}
                </span>
              )}
            </summary>
            <ul className="flex flex-col pb-3 pl-8">
              {g.rows.map((n) => (
                <li
                  key={n.roomCode}
                  className={`grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 border-l-4 py-1.5 pl-3 ${n.clash.length ? "border-danger bg-danger-tint" : n.maybe.length ? "border-d-dtd" : "border-transparent"}`}
                >
                  <b className="num min-w-14 text-lg">{n.roomCode}</b>
                  <span className="text-base [overflow-wrap:anywhere]">
                    {n.tags.map(x).join(", ")}
                    {n.note && <span className="meta block">{t("Ghi chú: {note}", { note: n.note })}</span>}
                    {n.clash.length > 0 && (
                      <span className="mt-0.5 flex items-start gap-1.5 font-bold text-danger">
                        <Icon name="warn" size={18} className="mt-0.5 flex-none" />
                        <span>
                          {t("Trùng kiêng: {list}. Đổi món trong suất.", {
                            list: n.clash.join(" · "),
                          })}
                        </span>
                      </span>
                    )}
                    {n.maybe.length > 0 && (
                      <span className="mt-0.5 flex items-start gap-1.5 font-semibold text-d-dtd">
                        <Icon name="warn" size={16} className="mt-0.5 flex-none" />
                        <span>
                          {t("Có thể trùng (AI gợi ý, cần xác minh): {list}", {
                            list: n.maybe.join(" · "),
                          })}
                        </span>
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
      {!noteRows.length && <p className="text-lg text-muted">{t("Không có suất nào cần kiêng")}</p>}
    </section>
  );

  const changes = (
    <section className="card flex flex-col px-4 py-5 sm:px-6" aria-labelledby="changes-title">
      <h2 id="changes-title" className="flex items-center gap-2 text-2xl font-bold">
        <Icon name="refresh" size={26} />
        {t("Đổi sau giờ chốt")}
      </h2>
      {/* Bảng tự tải lại khi có thay đổi: chỉ dòng mới trượt vào, phần còn lại đứng yên. Hiện đủ mọi lượt đổi. */}
      <AnimatedList as="ul" className="flex flex-col">
        {b.changed.map((c) => {
          const who = c.by ? t("Người sửa: {name}", { name: c.by }) : c.channel === "QR" ? t("Người nhà tự đổi qua QR") : null;
          const why = c.reason ? t("Lý do: {reason}", { reason: x(c.reason) }) : null;
          return (
            <li
              key={`${c.roomCode}-${c.at.getTime()}`}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 border-b border-line py-3 last:border-0"
            >
              <b className="num min-w-14 text-xl">{c.roomCode}</b>
              <span className="text-lg [overflow-wrap:anywhere]">
                {c.text === "Hủy" ? t("Hủy phiếu") : c.text.split(" · ").map(x).join(" · ")}
                {(who || why) && <span className="meta block">{[who, why].filter(Boolean).join(" · ")}</span>}
              </span>
              <time dateTime={c.at.toISOString()} className="meta num">
                {vnTime(c.at)}
              </time>
            </li>
          );
        })}
      </AnimatedList>
      {!b.changed.length && <p className="pt-2 text-lg text-muted">{t("Chưa có phiếu nào đổi sau giờ chốt")}</p>}
    </section>
  );

  return (
    <>
      <StaffBar area="kitchen" live={["tat-ca"]} />
      <header className="flex flex-col gap-3 border-b border-line bg-surface px-4 py-4 md:px-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col">
            <h1 className="text-3xl font-bold">{t("Bảng điều phối")}</h1>
            <span className="text-lg text-muted">
              {mt.title(meal)} · {weekdayName(date, locale)} {dmy(date)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className={`pill num h-10 px-4 text-lg ${b.locked ? "pill-lock" : "pill-todo"}`}>
              {b.locked
                ? t("Đã chốt {time}", { time: vnTime(b.cutoffAt) })
                : t("Chốt {time} · còn {left}", {
                    time: vnTime(b.cutoffAt),
                    left,
                  })}
            </span>
            {/* Hai thao tác in gom vào một menu; mỗi mục mở trang in riêng như trước. */}
            <details className="relative">
              <summary className="btn btn-ghost btn-sm list-none text-base [&::-webkit-details-marker]:hidden">
                <Icon name="print" size={20} />
                {t("In bảng / phiếu")}
                <Icon name="down" size={18} />
              </summary>
              <div className="card absolute right-0 z-20 mt-2 flex w-64 flex-col p-1.5 shadow-pop">
                <Link
                  href={`/kitchen/board/print?date=${date}&meal=${meal}&type=tickets`}
                  className="flex min-h-12 items-center gap-2 rounded-xl px-3 text-base font-semibold text-ink no-underline hover:bg-soft"
                >
                  {t("In phiếu tích món")}
                </Link>
                <Link
                  href={`/kitchen/board/print?date=${date}&meal=${meal}&type=guests`}
                  className="flex min-h-12 items-center gap-2 rounded-xl px-3 text-base font-semibold text-ink no-underline hover:bg-soft"
                >
                  {t("In bảng kê suất khách")}
                </Link>
              </div>
            </details>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <BoardControls
            date={date}
            meal={meal}
            meals={MEAL_KEYS.map((m) => ({ key: m, label: mt.name(m) }))}
            days={days}
            min={iso(range._min.serviceDate)}
            max={menuMax}
          />
        </div>
      </header>

      <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 pt-4 pb-7 md:px-8">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
          <Kpi label={t("Phòng đã đặt")} value={b.roomsOrdered} of={b.openAdmissions} />
          <Kpi label={t("Suất bệnh nhân")} value={b.totalPatient} />
          <Kpi label={t("Suất khách")} value={b.totalGuest} />
          <Kpi label={t("Tổng cần chuẩn bị")} value={total} tone="text-primary" />
        </dl>

        <BoardTabs
          tabs={[
            {
              id: "cooking",
              label: t("Nấu món"),
              count: t("{n, plural, other {# suất}}", { n: total }),
            },
            {
              id: "unordered",
              label: t("Chưa đặt"),
              count: t("{n, plural, other {# phòng}}", { n: missing }),
              attention: missing > 0,
            },
            {
              id: "diets",
              label: t("Kiêng khem & ghi chú"),
              count: t("{n, plural, other {# suất}}", { n: noteRows.length }),
            },
            {
              id: "changes",
              label: t("Đổi sau chốt"),
              count: t("{n, plural, other {# lượt}}", { n: b.changed.length }),
              attention: b.changed.length > 0,
            },
          ]}
          panels={{
            cooking: cook,
            unordered,
            diets: notes,
            changes,
          }}
        />
      </div>
    </>
  );
}

function Kpi({ label, value, of, tone }: { label: string; value: number; of?: number; tone?: string }) {
  return (
    <div className="flex flex-col gap-1 bg-surface px-5 py-3">
      <dt className="text-base text-muted">{label}</dt>
      <dd className={`num text-4xl leading-tight font-bold ${tone ?? "text-ink"}`}>
        {value}
        {of !== undefined && <span className="text-2xl font-semibold text-muted"> / {of}</span>}
      </dd>
    </div>
  );
}
