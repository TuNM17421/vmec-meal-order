"use client";

import { useState, useTransition } from "react";
import type { EatenLevel } from "@prisma/client";
import type { TrayRow } from "@/server/feedback";
import { Icon } from "@/app/[lang]/_components/icons";
import { Collapse } from "@/app/[lang]/_components/collapse";
import { AnimatedList } from "@/app/[lang]/_components/motion";
import { useExtracted } from "next-intl";
import { saveTrayAction } from "../actions";
import { markLiveSaved } from "@/app/[lang]/_components/live-refresh";

type Opt = { level: EatenLevel; label: string };
type Reason = { code: string; label: string };
type State = { level: EatenLevel | null; reasons: string[]; status: "idle" | "saving" | "saved" | "error"; error?: string };

/**
 * Các hàng thu khay. Bấm mức ăn là lưu ngay (không có nút Lưu chung, PVP đẩy xe đi tiếp).
 * Chọn Một nửa hoặc Ít thì hiện chip lý do; bấm chip cũng lưu ngay.
 */
export function TrayRows({ rows, levels, reasons }: { rows: TrayRow[]; levels: Opt[]; reasons: Reason[] }) {
  const [state, setState] = useState<Record<number, State>>(() =>
    Object.fromEntries(rows.map((r) => [r.orderId, { level: r.level, reasons: r.reasons, status: "idle" }])),
  );
  const [, start] = useTransition();
  const t = useExtracted();
  const [filter, setFilter] = useState<"todo" | "all">("all");

  function save(orderId: number, level: EatenLevel, reasonCodes: string[]) {
    const keep = level === "ALL" ? [] : reasonCodes;
    setState((s) => ({ ...s, [orderId]: { level, reasons: keep, status: "saving" } }));
    start(async () => {
      const r = await saveTrayAction({ orderId, level, reasons: keep }).catch(() => ({ ok: false as const, message: t("Mất kết nối, bấm lại để lưu") }));
      if (r.ok) markLiveSaved();
      setState((s) => ({ ...s, [orderId]: { ...s[orderId], status: r.ok ? "saved" : "error", error: r.ok ? undefined : r.message } }));
    });
  }

  const shown = rows.filter((r) => filter === "all" || !state[r.orderId].level);
  return (
    <section className="flex flex-col gap-2" aria-label={t("Danh sách khay")}>
      <div className="flex gap-2">
        <button type="button" className={`chip min-h-10 ${filter === "all" ? "on" : ""}`} onClick={() => setFilter("all")}>
          {t("Tất cả")}
        </button>
        <button type="button" className={`chip min-h-10 ${filter === "todo" ? "on" : ""}`} onClick={() => setFilter("todo")}>
          {t("Chưa thu · {n, number}", { n: rows.filter((r) => !state[r.orderId].level).length })}
        </button>
      </div>
      {/* Lọc "Chưa thu": khay vừa ghi mức ăn trượt ra khỏi danh sách thay vì biến mất đột ngột. Đổi bộ lọc thì dựng lại, chỉ mờ dần vào. */}
      <AnimatedList key={filter} as="div" className="list-in flex flex-col gap-2">
      {shown.map((r) => {
        const st = state[r.orderId];
        const waste = st.level === "HALF" || st.level === "LITTLE";
        return (
          <div
            key={r.orderId}
            className={`flex flex-col gap-2.5 rounded-[14px] border-[1.5px] bg-surface px-4 py-3 ${st.status === "error" ? "border-danger" : st.level ? "border-line" : "border-dashed border-muted"}`}
          >
            <div className="grid grid-cols-[minmax(64px,auto)_minmax(0,1fr)] items-center gap-3 md:grid-cols-[minmax(64px,auto)_minmax(0,1fr)_420px]">
              <b className="num text-xl">{r.roomCode}</b>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[16px] font-semibold" title={r.dish}>
                  {r.dish}
                </span>
                <span className="meta flex items-center gap-1.5">
                  {r.label}
                  {r.guests > 0 && <span>· {t("{n, plural, other {# suất khách}}", { n: r.guests })}</span>}
                  {st.status === "saving" && <span>· {t("Đang lưu…")}</span>}
                  {st.status === "saved" && (
                    <span className="inline-flex items-center gap-1 text-ok">
                      · <Icon name="check" size={16} /> {t("Đã lưu")}
                    </span>
                  )}
                </span>
              </span>
              <div role="radiogroup" aria-label={t("Mức ăn phòng {code}", { code: r.roomCode })} className="col-span-2 grid grid-cols-3 gap-1 rounded-[14px] bg-soft p-1 md:col-span-1">
                {levels.map((l) => {
                  const on = st.level === l.level;
                  return (
                    <button
                      key={l.level}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => save(r.orderId, l.level, st.reasons)}
                      className={`min-h-12 rounded-[11px] text-[15px] font-semibold ${
                        on ? (l.level === "ALL" ? "bg-primary text-white" : "bg-d-dtd text-white") : "text-muted"
                      }`}
                    >
                      {l.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <Collapse open={waste} gap={10}>
              <div className="flex flex-wrap items-center gap-2 md:pl-0">
                <span className="meta">{t("Lý do:")}</span>
                {reasons.map((x) => {
                  const on = st.reasons.includes(x.code);
                  return (
                    <button
                      key={x.code}
                      type="button"
                      aria-pressed={on}
                      className="chip min-h-10"
                      onClick={() => st.level && save(r.orderId, st.level, on ? st.reasons.filter((c) => c !== x.code) : [...st.reasons, x.code])}
                    >
                      {x.label}
                    </button>
                  );
                })}
              </div>
            </Collapse>
            {st.status === "error" && (
              <p role="alert" className="text-sm text-danger">
                {st.error}
              </p>
            )}
          </div>
        );
      })}
      </AnimatedList>
      {!shown.length && <p className="meta py-6 text-center">{t("Đã thu hết khay bữa này")}</p>}
    </section>
  );
}
