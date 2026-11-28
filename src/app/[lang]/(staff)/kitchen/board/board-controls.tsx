"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useExtracted } from "next-intl";
import { Seg } from "@/app/[lang]/_components/seg";
import { useBoardTab } from "./board-tabs";

/**
 * Chọn ngày và bữa của bảng điều phối. Đổi ngày/bữa giữ tab đang mở (đọc từ URL hiện tại, kể cả sau khi đổi tab
 * bằng pushState) và tải lại toàn bộ số liệu từ máy chủ.
 * Danh sách ngày kèm trạng thái đặt suất; ô "Ngày khác" vẫn mở được ngày bất kỳ trong khoảng đã đăng thực đơn.
 */
export function BoardControls({
  date,
  meal,
  meals,
  days,
  min,
  max,
}: {
  date: string;
  meal: string;
  meals: { key: string; label: string }[];
  days: { value: string; label: string }[];
  min?: string;
  max?: string;
}) {
  const t = useExtracted();
  const router = useRouter();
  const tab = useBoardTab();
  const href = (d: string, m: string) => `/kitchen/board?date=${d}&meal=${m}${tab === "cooking" ? "" : `&tab=${tab}`}`;
  const go = (d: string) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d !== date) router.push(href(d, meal));
  };

  return (
    <div className="flex max-w-full min-w-0 flex-wrap items-center gap-3">
      <label className="flex w-full min-w-0 items-center gap-2.5 sm:w-auto">
        <span className="text-lg text-muted">{t("Ngày")}</span>
        <select key={date} data-live-ignore defaultValue={date} onChange={(e) => go(e.target.value)} className="inp inp-sm num w-full min-w-0 sm:w-auto">
          {days.map((d) => (
            <option key={d.value} value={d.value}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <Seg as="nav" className="flex seg" aria-label={t("Chọn bữa")}>
        {meals.map((m) => (
          <Link
            key={m.key}
            href={href(date, m.key)}
            aria-current={m.key === meal ? "page" : undefined}
            className={`flex min-h-11 items-center rounded-xl px-5 text-lg font-semibold no-underline ${m.key === meal ? "bg-surface text-ink shadow-thumb" : "text-muted"}`}
          >
            {m.label}
          </Link>
        ))}
      </Seg>
      <label className="flex items-center gap-2">
        <span className="meta">{t("Ngày khác")}</span>
        <input
          data-live-ignore
          type="date"
          aria-label={t("Chọn ngày khác")}
          value={date}
          min={min}
          max={max}
          onChange={(e) => go(e.target.value)}
          className="inp inp-sm num w-auto py-0"
        />
      </label>
    </div>
  );
}
