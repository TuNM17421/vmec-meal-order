"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Tải lại dữ liệu trang định kỳ (bảng điều phối, tổng quan khoa) khi tab đang mở và có mạng. */
export function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
