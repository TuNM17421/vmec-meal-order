"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";
import { tr } from "@/i18n/server-text";
import { useRouter, useSearchParams } from "next/navigation";
import { usePath } from "@/app/[lang]/_components/use-path";
import { DeptMenu } from "@/app/[lang]/_components/dept-menu";
import { deptLines } from "@/app/[lang]/_components/dept";
import type { DeptOption } from "@/server/dashboard";
import { DEPT_COOKIE } from "./dept-cookie";

/**
 * Ô chọn khoa trên thanh trên (Trang chủ, Điều dưỡng, Phục vụ phòng). Nhớ khoa đã chọn (cookie) để lần sau mở
 * màn nào cũng vào đúng khoa đó. Đổi khoa thì giữ ngày và bữa, bỏ phòng đang chọn.
 * Huy hiệu cam: số phòng có bệnh nhân chưa đặt bữa sắp chốt.
 */
export function DeptPicker({ value, departments, hint }: { value: number; departments: DeptOption[]; hint?: string | null }) {
  const router = useRouter();
  const locale = useLocale();
  const path = usePath();
  const sp = useSearchParams();
  useEffect(() => {
    document.cookie = `${DEPT_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
  }, [value]);
  return (
    <DeptMenu
      value={value}
      options={departments.map((d) => ({ id: d.id, name: d.name, ...deptLines(d, undefined, locale), count: d.unordered }))}
      countHint={hint ? tr(locale, hint) : undefined}
      onPick={(id) => {
        const q = new URLSearchParams();
        q.set("departmentId", String(id));
        for (const k of ["ngay", "bua"]) {
          const v = sp.get(k);
          if (v) q.set(k, v);
        }
        router.push(`${path}?${q}`);
      }}
    />
  );
}
