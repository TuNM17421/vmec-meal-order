"use client";

import { useEffect } from "react";
import { useExtracted, useLocale } from "next-intl";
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
 * Huy hiệu cam: số phòng có bệnh nhân chưa đặt bữa sắp chốt. Khoa phụ trách của người đăng nhập lên đầu, ghi "Khoa phụ trách".
 */
export function DeptPicker({ value, departments, hint, mine }: { value: number; departments: DeptOption[]; hint?: string | null; mine?: number[] }) {
  const t = useExtracted();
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
      options={departments.map((d) => {
        const lines = deptLines(d, undefined, locale);
        // Khoa phụ trách (quản trị gán ở màn Tài khoản) xếp đầu bảng chọn, có ghi chú.
        const own = mine?.includes(d.id) ? t("Khoa phụ trách") : undefined;
        return { id: d.id, name: d.name, ...lines, sub: [own, lines.sub].filter(Boolean).join(" · ") || undefined, count: d.unordered };
      })}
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
