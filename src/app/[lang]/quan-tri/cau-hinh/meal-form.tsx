"use client";

import { Seg } from "@/app/[lang]/_components/seg";
import { useState } from "react";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import type { MealConfig } from "@/server/admin";
import { saveMealConfigAction } from "../actions";
import { useExtracted, useLocale } from "next-intl";
import { useMealText } from "@/app/[lang]/_components/meal-text";
import { labelDay } from "@/server/time";

const COLS = "grid-cols-[minmax(150px,auto)_minmax(0,260px)_minmax(0,140px)_minmax(0,130px)]";
/** Chốt vào hôm trước hay cùng ngày với bữa: nút chuyển hai lựa chọn. */
const DAY_OPTIONS = [-1, 0] as const;

/**
 * Giờ chốt và số món mỗi bữa. Lưu thì hỏi lại, nêu đúng thay đổi:
 * "Bữa trưa từ Thứ Ba 17/11 chốt lúc 09:00 thay vì 08:00".
 * Ngày áp dụng giống máy chủ (saveMealConfig): ngày mai, trừ khi giờ chốt cũ hoặc mới là hôm trước thì từ ngày kia.
 */
export function MealConfigForm({ meals, days }: { meals: MealConfig[]; days: { tomorrow: string; after: string } }) {
  const t = useExtracted();
  const locale = useLocale();
  const mt = useMealText();
  const when = (dayOffset: number, time: string) => (dayOffset === -1 ? t("{time} hôm trước", { time }) : time);
  const meal = (m: MealConfig) => mt.title(m.meal).toLowerCase();
  const current = (m: MealConfig) => ({ dayOffset: m.next?.dayOffset ?? m.dayOffset, time: m.next?.time ?? m.time, usualMax: m.usualMax });
  const [values, setValues] = useState(() => Object.fromEntries(meals.map((m) => [m.meal, current(m)])));
  const changes = meals.flatMap((m) => {
    const v = values[m.meal];
    const was = current(m);
    const out: string[] = [];
    if (v.time !== was.time || v.dayOffset !== was.dayOffset) {
      const from = was.dayOffset === -1 || v.dayOffset === -1 ? days.after : days.tomorrow;
      out.push(t("{meal} từ {from} chốt lúc {now} thay vì {was}", { meal: mt.title(m.meal), from, now: when(v.dayOffset, v.time), was: when(was.dayOffset, was.time) }));
    }
    if (v.usualMax !== was.usualMax) out.push(t("{meal}: số món thường lệ {now, number} thay vì {was, number}, áp dụng ngay", { meal: mt.title(m.meal), now: v.usualMax, was: was.usualMax }));
    return out;
  });
  return (
    <ActionForm
      action={saveMealConfigAction}
      className="card flex flex-col gap-3 p-5"
      confirm={
        changes.length
          ? {
              title: t("Lưu giờ chốt và số món?"),
              body: (
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px]">
                  {changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              ),
              confirmLabel: t("Lưu thay đổi"),
              danger: false,
              note: t("Phiếu đã đặt cho các ngày trước đó vẫn theo giờ chốt cũ."),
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
          <h2 className="text-lg font-bold">{t("Giờ chốt và số món mỗi bữa")}</h2>
          <span className="meta">{t("Giờ chốt mới áp dụng từ ngày kế tiếp. Số món áp dụng ngay.")}</span>
        </div>
        <div className={`grid ${COLS} items-center gap-3 border-b border-line pb-2 text-[13px] font-semibold text-muted`}>
          <span>{t("Bữa")}</span>
          <span>{t("Chốt vào")}</span>
          <span>{t("Giờ chốt")}</span>
          <span>{t("Số món thường lệ")}</span>
        </div>
        {meals.map((m) => (
          <div key={m.meal} className={`grid ${COLS} items-center gap-3 border-b border-line pb-3 last:border-0`}>
            <span className="flex flex-col">
              <b className="text-[16px]">{mt.title(m.meal)}</b>
              <span className="meta num whitespace-nowrap">{t("phát {time}", { time: m.serveTime })}</span>
            </span>
            <span className="flex flex-col gap-1">
              <Seg as="span" role="radiogroup" aria-label={t("Ngày chốt {meal}", { meal: meal(m) })} className="grid grid-cols-2 gap-1 rounded-[14px] bg-soft p-1" thumbClassName="bg-surface shadow-[0_1px_3px_rgb(28_42_56/0.14)]">
                {DAY_OPTIONS.map((v) => (
                  <label
                    key={v}
                    className="flex min-h-10 cursor-pointer items-center justify-center rounded-[11px] px-2 text-[15px] font-semibold whitespace-nowrap text-muted has-checked:bg-surface has-checked:text-primary has-checked:shadow-[0_1px_3px_rgb(28_42_56/0.14)] has-focus-visible:outline-2 has-focus-visible:outline-primary"
                  >
                    <input type="radio" name={`${m.meal}.dayOffset`} value={v} defaultChecked={current(m).dayOffset === v} className="sr-only" />
                    {v === -1 ? t("Hôm trước") : t("Cùng ngày")}
                  </label>
                ))}
              </Seg>
              {m.next && (
                <span className="text-[13px] font-semibold text-d-dtd">
                  {t("Đang dùng {now} · mới từ {from}", { now: when(m.dayOffset, m.time), from: labelDay(m.next.from, locale) })}
                </span>
              )}
            </span>
            <span className="flex flex-col gap-1">
              <input
                type="text"
                inputMode="numeric"
                pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
                placeholder="HH:MM"
                title={t("Giờ dạng 24 giờ, vd. 09:00")}
                name={`${m.meal}.time`}
                required
                defaultValue={current(m).time}
                aria-label={t("Giờ chốt {meal}", { meal: meal(m) })}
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
                aria-label={t("Số món thường lệ {meal}", { meal: meal(m) })}
                className="inp num min-h-12"
              />
              <FieldMessage name={`${m.meal}.usualMax`} />
            </span>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="meta">{t("Bữa có nhiều món hơn thường lệ chỉ bị cảnh báo, không bị chặn")}</span>
          <SubmitButton disabled={!changes.length}>{t("Lưu giờ chốt và số món")}</SubmitButton>
        </div>
      </div>
    </ActionForm>
  );
}
