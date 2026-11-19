"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

/**
 * Đặt trong <details> của ô chọn phòng: mở ra thì cuộn sẵn tới phòng đang xem (aria-current);
 * chọn phòng khác thì đóng lại. Đổi tab lọc (cùng phòng) vẫn để mở.
 */
export function ScrollCurrentOnOpen() {
  const ref = useRef<HTMLSpanElement>(null);
  const room = useSearchParams().get("phong");

  useEffect(() => {
    const d = ref.current?.closest("details");
    if (!d) return;
    const onToggle = () => {
      if (d.open) d.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
    };
    d.addEventListener("toggle", onToggle);
    return () => d.removeEventListener("toggle", onToggle);
  }, []);

  useEffect(() => {
    const d = ref.current?.closest("details");
    if (d?.open) d.open = false;
  }, [room]);

  return <span ref={ref} hidden />;
}
