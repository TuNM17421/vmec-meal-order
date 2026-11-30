"use client";

// Nhập ngày: gõ thẳng dd/mm/yyyy (tự thêm dấu /) hoặc bấm nút lịch để chọn (react-day-picker). Trên đầu lịch, bấm tháng
// hoặc năm thì lịch đổi thành lưới tháng, lưới năm (năm sinh xa nên không bấm lùi từng tháng); chọn năm xong sang tháng,
// rồi sang ngày. Bấm ra ngoài hoặc Esc thì đóng. Giá trị là "YYYY-MM-DD" (không có giờ); chữ chưa thành ngày hợp lệ thì
// giá trị là "" để không lưu nhầm ngày cũ.

import { useEffect, useId, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import { enUS, vi } from "react-day-picker/locale";
import { useExtracted, useLocale } from "next-intl";
import { Icon } from "./icons";
import { maskDateText, parseDateText } from "./date-text";

const toDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const isoToVn = (iso: string) => iso.split("-").reverse().join("/");

export function DatePicker(props: {
  id: string;
  value: string;
  onChange: (iso: string) => void;
  /** Ngày muộn nhất chọn được ("YYYY-MM-DD"), vd. hôm nay với ngày sinh. */
  max: string;
  /** Số năm lùi lại tối đa tính từ max (ô sổ năm). */
  years?: number;
  /** Tháng mở lịch khi chưa chọn ngày ("YYYY-MM-DD"). */
  initial?: string;
  placeholder: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const { value, max, years = 120 } = props;
  const locale = useLocale();
  const t = useExtracted();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"days" | "months" | "years">("days");
  const [text, setText] = useState(value ? isoToVn(value) : "");
  const [touched, setTouched] = useState(false);
  // Giá trị đổi từ bên ngoài (điền sẵn từ lượt cũ, chọn trên lịch) thì ô chữ đổi theo; do chính ô này gõ thì giữ chữ đang gõ.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value ? isoToVn(value) : "");
    setTouched(false);
  }
  const [month, setMonth] = useState(() => toDate(value || props.initial || max));
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const yearList = useRef<HTMLDivElement>(null);
  const dialogId = useId();
  const maxDate = toDate(max);
  const minDate = new Date(maxDate.getFullYear() - years, 0, 1);

  const parsed = parseDateText(text, toIso(minDate), max);
  const problem =
    !touched || "iso" in parsed || parsed.error === "empty" ? null
    : parsed.error === "incomplete" ? t("Gõ đủ ngày/tháng/năm, ví dụ 05/03/1980")
    : parsed.error === "invalid" ? t("Ngày này không có trên lịch")
    : parsed.error === "future" ? t("Ngày này chưa tới")
    : t("Năm quá xa, xem lại");
  const bad = props.invalid || !!problem;

  const type = (next: string, atEnd: boolean) => {
    const s = maskDateText(text, next, atEnd);
    const p = parseDateText(s, toIso(minDate), max);
    const v = "iso" in p ? p.iso : "";
    setText(s);
    setTouched(false);
    setSeen(v);
    if (v !== value) props.onChange(v);
    if (v) setMonth(toDate(v));
  };

  const monthName = (m: number) => (locale === "en" ? new Date(2000, m, 1).toLocaleString("en", { month: "short" }) : `Tháng ${m + 1}`);
  const y = month.getFullYear();
  const first = (yy: number, m: number) => new Date(yy, m, 1);
  const outside = (d: Date) => d > maxDate || d < minDate;
  const go = (d: Date) => setMonth(d > maxDate ? first(maxDate.getFullYear(), maxDate.getMonth()) : d < minDate ? minDate : d);
  const head = "num flex h-11 items-center gap-1 rounded-xl px-2.5 text-lg font-bold hover:bg-soft focus-visible:outline-2 focus-visible:outline-primary";
  const arrow = "grid size-11 place-items-center rounded-xl text-muted hover:bg-soft hover:text-ink disabled:pointer-events-none disabled:opacity-30";
  const cell = (on: boolean) =>
    `num h-11 rounded-xl text-base focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-30 ${on ? "bg-primary font-semibold text-white" : "hover:bg-primary-soft"}`;

  // Mở lưới tháng, năm: đặt con trỏ vào ô đang chọn và cuộn nó vào giữa.
  useEffect(() => {
    if (!open || view === "days") return;
    const el = yearList.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    el?.focus({ preventScroll: true });
    if (el && yearList.current) yearList.current.scrollTop = el.offsetTop - yearList.current.clientHeight / 2 + el.clientHeight / 2;
  }, [open, view]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <div className="relative">
        <input
          id={props.id}
          value={text}
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          placeholder={t("dd/mm/yyyy")}
          aria-invalid={bad || undefined}
          aria-describedby={[props.describedBy, problem ? `${dialogId}-e` : null].filter(Boolean).join(" ") || undefined}
          onChange={(e) => type(e.target.value, e.target.selectionStart === e.target.value.length)}
          onPaste={(e) => {
            // Dán cả chuỗi: maxLength không cắt mất phần sau khi có khoảng trắng thừa.
            const p = e.clipboardData.getData("text").trim();
            if (!("iso" in parseDateText(p, toIso(minDate), max))) return;
            e.preventDefault();
            type(p, false);
          }}
          onBlur={() => {
            setTouched(true);
            if ("iso" in parsed) setText(isoToVn(parsed.iso));
          }}
          onKeyDown={(e) => {
            // Enter chốt chữ đang gõ, không gửi form.
            if (e.key !== "Enter") return;
            e.preventDefault();
            setTouched(true);
            if ("iso" in parsed) setText(isoToVn(parsed.iso));
          }}
          className={`inp num pr-14 font-normal ${bad ? "border-danger!" : ""}`}
        />
        <button
          ref={button}
          type="button"
          aria-label={props.placeholder}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? dialogId : undefined}
          onClick={() => {
            if (!open) go(toDate(value || props.initial || max));
            setView("days");
            setOpen((o) => !o);
          }}
          className={`absolute top-1/2 right-1.5 grid size-11 -translate-y-1/2 place-items-center rounded-xl hover:bg-soft ${open ? "bg-primary-soft text-primary" : "text-muted"}`}
        >
          <Icon name="calendar" size={22} />
        </button>
      </div>
      {problem && !props.invalid && (
        <span id={`${dialogId}-e`} role="alert" className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-danger">
          <Icon name="warn" size={16} />
          {problem}
        </span>
      )}

      {open && (
        <div
          id={dialogId}
          role="dialog"
          aria-label={props.placeholder}
          className="absolute top-[calc(var(--inp-h,56px)+8px)] left-0 z-30 rounded-2xl border border-line bg-surface p-3 font-normal shadow-pop"
        >
          <div className="flex h-11 w-[308px] items-center">
            <button type="button" aria-expanded={view === "months"} onClick={() => setView(view === "months" ? "days" : "months")} className={`${head} ${view === "months" ? "bg-primary-soft text-primary" : ""}`}>
              {monthName(month.getMonth())}
              <Icon name="down" size={18} className={`transition-transform ${view === "months" ? "rotate-180" : ""}`} />
            </button>
            <button type="button" aria-expanded={view === "years"} onClick={() => setView(view === "years" ? "days" : "years")} className={`${head} ${view === "years" ? "bg-primary-soft text-primary" : ""}`}>
              {y}
              <Icon name="down" size={18} className={`transition-transform ${view === "years" ? "rotate-180" : ""}`} />
            </button>
            {view === "days" && (
              <span className="ml-auto flex">
                <button type="button" aria-label={t("Tháng trước")} disabled={first(y, month.getMonth()) <= minDate} onClick={() => go(first(y, month.getMonth() - 1))} className={arrow}>
                  <Icon name="left" size={20} />
                </button>
                <button type="button" aria-label={t("Tháng sau")} disabled={outside(first(y, month.getMonth() + 1))} onClick={() => go(first(y, month.getMonth() + 1))} className={arrow}>
                  <Icon name="right" size={20} />
                </button>
              </span>
            )}
          </div>
          {view === "months" && (
            <div ref={yearList} role="group" aria-label={t("Chọn tháng")} className="mt-2 grid w-[308px] grid-cols-3 gap-2">
              {Array.from({ length: 12 }, (_, m) => (
                <button key={m} type="button" aria-pressed={m === month.getMonth()} disabled={outside(first(y, m))} onClick={() => { go(first(y, m)); setView("days"); }} className={cell(m === month.getMonth())}>
                  {monthName(m)}
                </button>
              ))}
            </div>
          )}
          {view === "years" && (
            <div ref={yearList} role="group" aria-label={t("Chọn năm")} className="relative mt-2 grid max-h-[300px] w-[308px] grid-cols-4 gap-1.5 overflow-y-auto">
              {Array.from({ length: years + 1 }, (_, i) => maxDate.getFullYear() - i).map((yy) => (
                <button key={yy} type="button" aria-pressed={yy === y} onClick={() => { go(first(yy, month.getMonth())); setView("months"); }} className={`${cell(yy === y)} shrink-0`}>
                  {yy}
                </button>
              ))}
            </div>
          )}
          {view === "days" && (
          <DayPicker
            mode="single"
            locale={locale === "en" ? enUS : vi}
            hideNavigation
            showOutsideDays
            fixedWeeks
            autoFocus
            month={month}
            onMonthChange={setMonth}
            startMonth={minDate}
            endMonth={maxDate}
            disabled={[{ after: maxDate }, { before: minDate }]}
            selected={value ? toDate(value) : undefined}
            onSelect={(d) => {
              if (!d) return;
              const v = toIso(d);
              setText(isoToVn(v));
              setTouched(false);
              setSeen(v);
              props.onChange(v);
              setOpen(false);
              button.current?.focus();
            }}
            classNames={{
              root: "relative w-[308px] select-none text-base text-ink",
              months: "flex flex-col",
              month: "flex flex-col gap-2",
              month_caption: "sr-only",
              month_grid: "w-full border-collapse",
              weekdays: "flex",
              weekday: "flex h-9 w-11 items-center justify-center text-sm font-semibold text-muted",
              week: "mt-0.5 flex",
              day: "group size-11 p-0.5 text-center",
              day_button:
                "num grid size-10 place-items-center rounded-xl text-base hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-primary " +
                "group-data-[today=true]:font-bold group-data-[today=true]:text-primary " +
                "group-data-[outside=true]:text-muted/60 " +
                "group-data-[selected=true]:bg-primary group-data-[selected=true]:font-semibold group-data-[selected=true]:text-white group-data-[selected=true]:hover:bg-primary-hover " +
                "disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent",
            }}
          />
          )}
        </div>
      )}
    </div>
  );
}
