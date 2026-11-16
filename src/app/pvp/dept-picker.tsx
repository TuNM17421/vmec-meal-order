"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DEPT_COOKIE } from "./dept-cookie";

/**
 * Ô chọn khoa trên thanh trên của các màn Phục vụ phòng. Nhớ khoa đã chọn (cookie) để lần sau mở
 * Tổng quan, Đi buồng hay Thu khay đều vào đúng khoa đó. Đổi khoa thì giữ ngày, bỏ phòng đang chọn.
 */
export function DeptPicker({ value, departments }: { value: number; departments: { id: number; name: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  useEffect(() => {
    document.cookie = `${DEPT_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
  }, [value]);
  if (departments.length < 2) return <span className="truncate">{departments[0]?.name}</span>;
  return (
    <select
      aria-label="Chọn khoa"
      value={value}
      onChange={(e) => {
        const q = new URLSearchParams();
        q.set("khoa", e.target.value);
        for (const k of ["ngay", "bua"]) {
          const v = sp.get(k);
          if (v) q.set(k, v);
        }
        router.push(`${path}?${q}`);
      }}
      className="inp min-h-11 w-auto max-w-[min(60vw,320px)] min-w-[180px] shrink-0 truncate py-0 pr-9 text-lg font-semibold"
    >
      {departments.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </select>
  );
}
