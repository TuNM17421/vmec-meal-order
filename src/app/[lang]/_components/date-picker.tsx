"use client";

// Chọn ngày bằng lịch dạng bảng (react-day-picker), không gõ tay. Ô hiện ngày đã chọn dạng dd/mm/yyyy, bấm vào thì
// mở lịch nổi ngay dưới ô: chọn tháng, năm bằng hai ô sổ trên đầu lịch (năm sinh xa nên không bấm lùi từng tháng),
// rồi bấm ngày. Bấm ra ngoài hoặc Esc thì đóng. Giá trị là chuỗi "YYYY-MM-DD" (ngày Việt Nam, không có giờ).

import { useEffect, useId, useRef, useState } from "react";
import { DayPicker, type ChevronProps } from "react-day-picker";
import { enUS, vi } from "react-day-picker/locale";
import { useLocale } from "next-intl";
import { Icon } from "./icons";

const toDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const isoToVn = (iso: string) => iso.split("-").reverse().join("/");

function Chevron({ orientation, size = 20, className }: ChevronProps) {
  const d = { left: "M15 6l-6 6 6 6", right: "M9 6l6 6-6 6", up: "M6 15l6-6 6 6", down: "M6 9l6 6 6-6" }[orientation ?? "left"];
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={d} />
    </svg>
  );
}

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
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => toDate(value || props.initial || max));
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const dialogId = useId();
  const maxDate = toDate(max);
  const minDate = new Date(maxDate.getFullYear() - years, 0, 1);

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
      <button
        ref={button}
        id={props.id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-describedby={props.describedBy}
        onClick={() => {
          if (!open) setMonth(toDate(value || props.initial || max));
          setOpen((o) => !o);
        }}
        className={`inp flex items-center justify-between gap-3 text-left font-normal ${props.invalid ? "border-2! border-danger! bg-danger-tint!" : open ? "border-primary" : ""}`}
      >
        <span className={value ? "num text-ink" : "text-muted"}>{value ? isoToVn(value) : props.placeholder}</span>
        <Icon name="calendar" size={22} className="shrink-0 text-muted" />
      </button>

      {open && (
        <div
          id={dialogId}
          role="dialog"
          aria-label={props.placeholder}
          className="absolute top-full left-0 z-30 mt-2 rounded-2xl border border-line bg-surface p-3 shadow-pop"
        >
          <DayPicker
            mode="single"
            locale={locale === "en" ? enUS : vi}
            captionLayout="dropdown"
            reverseYears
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
              props.onChange(toIso(d));
              setOpen(false);
              button.current?.focus();
            }}
            components={{ Chevron }}
            // "Tháng 3" thay cho "Tháng Ba" (gọn, dễ đọc); tiếng Anh dùng tên tháng ngắn "Mar".
            formatters={{
              formatMonthDropdown: (d) => (locale === "en" ? d.toLocaleString("en", { month: "short" }) : `Tháng ${d.getMonth() + 1}`),
            }}
            classNames={{
              root: "relative w-[308px] select-none text-base text-ink",
              months: "flex flex-col",
              month: "flex flex-col gap-2",
              month_caption: "flex h-11 items-center pr-[92px] pl-1",
              dropdowns: "flex items-center gap-1",
              dropdown_root: "relative inline-flex rounded-xl has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-primary",
              dropdown: "absolute inset-0 w-full cursor-pointer opacity-0",
              caption_label: "flex h-10 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-lg font-bold hover:bg-soft",
              nav: "absolute top-0 right-0 flex h-11 items-center gap-1",
              button_previous:
                "grid size-10 place-items-center rounded-xl text-muted hover:bg-soft hover:text-ink aria-disabled:pointer-events-none aria-disabled:opacity-30",
              button_next:
                "grid size-10 place-items-center rounded-xl text-muted hover:bg-soft hover:text-ink aria-disabled:pointer-events-none aria-disabled:opacity-30",
              chevron: "fill-none",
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
        </div>
      )}
    </div>
  );
}
