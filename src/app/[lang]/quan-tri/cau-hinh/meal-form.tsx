"use client";

import { useState } from "react";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import type { MealConfig } from "@/server/admin";
import { saveMealConfigAction } from "../actions";

const COLS = "grid-cols-[minmax(150px,auto)_minmax(0,260px)_minmax(0,140px)_minmax(0,130px)]";
/** Chốt vào hôm trước hay cùng ngày với bữa: nút chuyển hai lựa chọn. */
const DAY_OPTIONS = [
  [-1, "Hôm trước"],
  [0, "Cùng ngày"],
] as const;
const when = (dayOffset: number, time: string) => `${time}${dayOffset === -1 ? " hôm trước" : ""}`;

/**
 * Giờ chốt và số món mỗi bữa. Lưu thì hỏi lại, nêu đúng thay đổi:
 * "Bữa trưa từ Thứ Ba 17/11 chốt lúc 09:00 thay vì 08:00".
 * Ngày áp dụng giống máy chủ (saveMealConfig): ngày mai, trừ khi giờ chốt cũ hoặc mới là hôm trước thì từ ngày kia.
 */
export function MealConfigForm({ meals, days }: { meals: MealConfig[]; days: { tomorrow: string; after: string } }) {
  const current = (m: MealConfig) => ({ dayOffset: m.next?.dayOffset ?? m.dayOffset, time: m.next?.time ?? m.time, usualMax: m.usualMax });
  const [values, setValues] = useState(() => Object.fromEntries(meals.map((m) => [m.meal, current(m)])));
  const changes = meals.flatMap((m) => {
    const v = values[m.meal];
    const was = current(m);
    const out: string[] = [];
    if (v.time !== was.time || v.dayOffset !== was.dayOffset) {
      const from = was.dayOffset === -1 || v.dayOffset === -1 ? days.after : days.tomorrow;
      out.push(`Bữa ${m.label.toLowerCase()} từ ${from} chốt lúc ${when(v.dayOffset, v.time)} thay vì ${when(was.dayOffset, was.time)}`);
    }
    if (v.usualMax !== was.usualMax) out.push(`Bữa ${m.label.toLowerCase()}: số món thường lệ ${v.usualMax} thay vì ${was.usualMax}, áp dụng ngay`);
    return out;
  });
  return (
    <ActionForm
      action={saveMealConfigAction}
      className="card flex flex-col gap-3 p-5"
      confirm={
        changes.length
          ? {
              title: "Lưu giờ chốt và số món?",
              body: (
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px]">
                  {changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              ),
              confirmLabel: "Lưu thay đổi",
              danger: false,
              note: "Phiếu đã đặt cho các ngày trước đó vẫn theo giờ chốt cũ.",
            }
          : undefined
      }
    >
      <div
        className="contents"
        onChange={(e) => {
          const form = (e.target as HTMLElement).closest("form");
          if (!form) return;
          const d = new FormData(form);
          setValues(
            Object.fromEntries(
              meals.map((m) => [
                m.meal,
                { dayOffset: Number(d.get(`${m.meal}.dayOffset`)), time: String(d.get(`${m.meal}.time`) ?? ""), usualMax: Number(d.get(`${m.meal}.usualMax`)) },
              ]),
            ),
          );
        }}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">Giờ chốt và số món mỗi bữa</h2>
          <span className="meta">Giờ chốt mới áp dụng từ ngày kế tiếp. Số món áp dụng ngay.</span>
        </div>
        <div className={`grid ${COLS} items-center gap-3 border-b border-line pb-2 text-[13px] font-semibold text-muted`}>
          <span>Bữa</span>
          <span>Chốt vào</span>
          <span>Giờ chốt</span>
          <span>Số món thường lệ</span>
        </div>
        {meals.map((m) => (
          <div key={m.meal} className={`grid ${COLS} items-center gap-3 border-b border-line pb-3 last:border-0`}>
            <span className="flex flex-col">
              <b className="text-[16px]">{m.label}</b>
              <span className="meta num whitespace-nowrap">phát {m.serveTime}</span>
            </span>
            <span className="flex flex-col gap-1">
              <span role="radiogroup" aria-label={`Ngày chốt bữa ${m.label.toLowerCase()}`} className="grid grid-cols-2 gap-1 rounded-[14px] bg-soft p-1">
                {DAY_OPTIONS.map(([v, label]) => (
                  <label
                    key={v}
                    className="flex min-h-10 cursor-pointer items-center justify-center rounded-[11px] px-2 text-[15px] font-semibold whitespace-nowrap text-muted has-checked:bg-surface has-checked:text-primary has-checked:shadow-[0_1px_3px_rgb(28_42_56/0.14)] has-focus-visible:outline-2 has-focus-visible:outline-primary"
                  >
                    <input type="radio" name={`${m.meal}.dayOffset`} value={v} defaultChecked={current(m).dayOffset === v} className="sr-only" />
                    {label}
                  </label>
                ))}
              </span>
              {m.next && (
                <span className="text-[13px] font-semibold text-d-dtd">
                  Đang dùng {when(m.dayOffset, m.time)} · mới từ {m.next.fromLabel}
                </span>
              )}
            </span>
            <span className="flex flex-col gap-1">
              <input
                type="text"
                inputMode="numeric"
                pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
                placeholder="HH:MM"
                title="Giờ dạng 24 giờ, vd. 09:00"
                name={`${m.meal}.time`}
                required
                defaultValue={current(m).time}
                aria-label={`Giờ chốt bữa ${m.label.toLowerCase()}`}
                className="inp num min-h-12"
              />
              <FieldMessage name={`${m.meal}.time`} />
            </span>
            <span className="flex flex-col gap-1">
              <input
                type="number"
                name={`${m.meal}.usualMax`}
                required
                min={1}
                max={10}
                defaultValue={m.usualMax}
                inputMode="numeric"
                aria-label={`Số món thường lệ bữa ${m.label.toLowerCase()}`}
                className="inp num min-h-12"
              />
              <FieldMessage name={`${m.meal}.usualMax`} />
            </span>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="meta">Bữa có nhiều món hơn thường lệ chỉ bị cảnh báo, không bị chặn</span>
          <SubmitButton disabled={!changes.length}>Lưu giờ chốt và số món</SubmitButton>
        </div>
      </div>
    </ActionForm>
  );
}
