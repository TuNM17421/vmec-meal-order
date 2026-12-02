"use client";

// BEP04: bảng danh mục món. Gắn thẻ thành phần ngay trên dòng (chạm ô mở hàng nhãn, bật tắt là lưu),
// chọn nhiều món để gắn cùng một thẻ. Khi ngăn Sửa mở, bảng chỉ giữ cột Ảnh và Tên món.

import Link from "next/link";
import { startTransition, useState } from "react";
import { DietBadge } from "@/app/[lang]/_components/diet";
import { DishPhoto } from "@/app/[lang]/_components/dish-photo";
import { TRAITS } from "@/server/traits";
import { reviewDishSuggestionsAction, setDishTraitsAction } from "../actions";
import { AiSuggestChips } from "../ai-suggest";
import { useNotice } from "@/app/[lang]/_components/action-form";
import { useExtracted, useLocale } from "next-intl";
import { tr } from "@/i18n/server-text";
import { markLiveSaved } from "@/app/[lang]/_components/live-refresh";

export type DishRow = {
  id: number;
  name: string;
  photo: string | null;
  standing: string | null;
  diets: { code: string; name: string }[];
  traits: string[];
  traitsSet: boolean;
  /** Gợi ý AI chờ duyệt (chỉ khi chưa gắn thẻ). */
  ai?: { category: string | null; traits: string[]; diets: string[]; unsure: boolean };
  editHref: string;
};

const LABEL: Record<string, string> = Object.fromEntries(TRAITS.map((t) => [t.code, t.label]));

export function DishTable({
  rows,
  editingId,
  compact,
  dietName,
}: {
  rows: DishRow[];
  editingId?: number;
  compact: boolean;
  dietName?: Record<string, string>;
}) {
  const notify = useNotice();
  const tx = useExtracted();
  const locale = useLocale();
  const [open, setOpen] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  // Hiện ngay trên màn trong lúc chờ lưu.
  const [local, setLocal] = useState<Record<number, string[]>>({});

  const send = (ids: number[], mode: "set" | "add" | "remove", traits: string[], optimistic?: (old: string[]) => string[]) => {
    const data = new FormData();
    ids.forEach((id) => data.append("id", String(id)));
    data.set("mode", mode);
    traits.forEach((t) => data.append("traits", t));
    if (optimistic) setLocal((s) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, optimistic(s[id] ?? rows.find((r) => r.id === id)!.traits)])) }));
    setBusy(true);
    startTransition(async () => {
      const r = await setDishTraitsAction(null, data);
      setBusy(false);
      if (r) notify?.(r);
      if (r?.ok) {
        setLocal({});
        markLiveSaved();
      }
    });
  };

  const review = (id: number, mode: "nhan" | "bo") => {
    const data = new FormData();
    data.set("id", String(id));
    data.set("mode", mode);
    setBusy(true);
    startTransition(async () => {
      const r = await reviewDishSuggestionsAction(null, data);
      setBusy(false);
      if (r) notify?.(r);
    });
  };

  const traitsOf = (r: DishRow) => local[r.id] ?? r.traits;
  const setOf = (r: DishRow) => r.id in local || r.traitsSet;
  const all = rows.length > 0 && rows.every((r) => picked.has(r.id));

  return (
    <div className="flex min-h-0 flex-col gap-2.5">
      {picked.size > 0 && !compact && (
        <div className="card sticky top-2 z-10 flex flex-wrap items-center gap-2 border-primary px-4 py-3 shadow-pop">
          <b className="mr-1 text-base">{tx("Gắn thẻ cho {n, number} món:", { n: picked.size })}</b>
          {TRAITS.map((t) => (
            <button key={t.code} type="button" disabled={busy} onClick={() => send([...picked], "add", [t.code], (o) => [...new Set([...o, t.code])])} className="chip min-h-11 text-sm">
              + {tr(locale, t.label)}
            </button>
          ))}
          <button type="button" disabled={busy} onClick={() => send([...picked], "set", [], () => [])} className="chip min-h-11 text-sm">
            {tx("Không có")}
          </button>
          <button type="button" onClick={() => setPicked(new Set())} className="btn btn-ghost btn-sm ml-auto min-h-11">
            {tx("Bỏ chọn")}
          </button>
        </div>
      )}
      {/* Từ lg bảng tự cuộn bên trong (ẩn thanh cuộn), dòng tiêu đề dính trên cùng. */}
      <div className="card no-scrollbar min-h-0 overflow-x-auto lg:overflow-y-auto">
        <table className="num w-full border-collapse">
          <thead className="lg:sticky lg:top-0 lg:z-[2] lg:bg-surface lg:shadow-[inset_0_-1px_0_var(--color-line)]">
            <tr className="border-b border-line text-left text-sm font-semibold text-muted">
              {!compact && (
                <th className="w-12 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label={tx("Chọn tất cả món trong bảng")}
                    checked={all}
                    onChange={() => setPicked(all ? new Set() : new Set(rows.map((r) => r.id)))}
                    className="size-5 accent-primary"
                  />
                </th>
              )}
              <th className="w-[92px] px-3 py-2.5">{tx("Ảnh")}</th>
              <th className="px-3 py-2.5 whitespace-nowrap">{tx("Tên món")}</th>
              {!compact && (
                <>
                  <th className="hidden px-3 py-2.5 whitespace-nowrap xl:table-cell">{tx("Luôn có")}</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">{tx("Hợp chế độ")}</th>
                  <th className="min-w-[180px] px-3 py-2.5 xl:min-w-[220px]">{tx("Thành phần cần báo")}</th>
                  <th />
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const t = traitsOf(r);
              const isOpen = open === r.id && !compact;
              return (
                <tr key={r.id} className={`border-b border-line align-top last:border-0 ${editingId === r.id ? "bg-primary-soft" : picked.has(r.id) ? "bg-soft" : ""}`}>
                  {!compact && (
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        aria-label={tx("Chọn {name}", { name: r.name })}
                        checked={picked.has(r.id)}
                        onChange={() =>
                          setPicked((s) => {
                            const n = new Set(s);
                            if (n.has(r.id)) n.delete(r.id);
                            else n.add(r.id);
                            return n;
                          })
                        }
                        className="size-5 accent-primary"
                      />
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    <DishPhoto src={r.photo} alt={r.name} width={64} />
                  </td>
                  <td className="min-w-32 px-3 py-2.5 text-base font-semibold xl:min-w-40">
                    {compact ? (
                      <Link href={r.editHref} className="text-ink no-underline">
                        {r.name}
                      </Link>
                    ) : (
                      <>
                        {r.name}
                        {/* Máy tính bảng: cột Luôn có ẩn, ghi gọn dưới tên món. */}
                        <span className="meta block font-normal xl:hidden">{r.standing ? tx("Luôn có: {meals}", { meals: r.standing }) : tx("Theo thực đơn ngày")}</span>
                      </>
                    )}
                  </td>
                  {!compact && (
                    <>
                      <td className="hidden px-3 py-2.5 text-base whitespace-nowrap xl:table-cell">{r.standing ?? <span className="meta">{tx("Theo thực đơn ngày")}</span>}</td>
                      <td className="px-3 py-2.5">
                        <span className="flex flex-wrap gap-1">
                          {r.diets.length ? r.diets.map((x) => <DietBadge key={x.code} code={x.code} name={x.name} />) : <span className="meta whitespace-nowrap">{tx("Chưa khai báo")}</span>}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setOpen(isOpen ? null : r.id)}
                          className="flex min-h-11 w-full items-center gap-1.5 rounded-lg px-2 text-left text-base hover:bg-soft"
                        >
                          {!setOf(r) ? (
                            <span className="pill pill-todo">{tx("Chưa gắn thẻ")}</span>
                          ) : t.length ? (
                            t.map((x) => tr(locale, LABEL[x] ?? x)).join(", ")
                          ) : (
                            <span className="meta">{tx("Không có")}</span>
                          )}
                          <span className="meta ml-auto text-xs">{isOpen ? tx("Xong") : tx("Sửa")}</span>
                        </button>
                        {r.ai && !setOf(r) && (
                          <div className="flex flex-col gap-1.5 px-2 pt-1 pb-1.5">
                            <AiSuggestChips category={r.ai.category} traits={r.ai.traits} diets={r.ai.diets} unsure={r.ai.unsure} dietName={dietName} />
                            <span className="flex gap-1.5">
                              <button type="button" disabled={busy} onClick={() => review(r.id, "nhan")} className="btn btn-pri btn-sm min-h-10">
                                Nhận
                              </button>
                              <button type="button" disabled={busy} onClick={() => review(r.id, "bo")} className="btn btn-ghost btn-sm min-h-10">
                                Bỏ
                              </button>
                            </span>
                          </div>
                        )}
                        {isOpen && (
                          <div className="flex flex-wrap gap-1.5 pt-1.5">
                            {TRAITS.map((x) => {
                              const on = t.includes(x.code);
                              return (
                                <button
                                  key={x.code}
                                  type="button"
                                  aria-pressed={on}
                                  disabled={busy}
                                  onClick={() => {
                                    const next = on ? t.filter((c) => c !== x.code) : [...t, x.code];
                                    send([r.id], "set", next, () => next);
                                  }}
                                  className="chip min-h-11 text-sm"
                                >
                                  {tr(locale, x.label)}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              aria-pressed={setOf(r) && !t.length}
                              disabled={busy}
                              onClick={() => send([r.id], "set", [], () => [])}
                              className="chip min-h-11 text-sm"
                            >
                              {tx("Không có")}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Link href={r.editHref} className="btn btn-ghost btn-sm no-underline">
                          {tx("Sửa")}
                        </Link>
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
