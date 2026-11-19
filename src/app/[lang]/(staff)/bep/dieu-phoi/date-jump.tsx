"use client";

import { useRouter } from "next/navigation";
import { useExtracted } from "next-intl";

/** Ô chọn ngày cạnh Hôm qua, Hôm nay, Ngày mai: chỉ trong khoảng đã đăng thực đơn. */
export function DateJump({ value, meal, min, max }: { value: string; meal: string; min?: string; max?: string }) {
  const router = useRouter();
  const t = useExtracted();
  return (
    <input
      type="date"
      aria-label={t("Chọn ngày khác")}
      value={value}
      min={min}
      max={max}
      onChange={(e) => {
        const d = e.target.value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(d)) router.push(`/bep/dieu-phoi?ngay=${d}&bua=${meal}`);
      }}
      className="inp num min-h-12 w-auto py-0 text-base"
    />
  );
}
