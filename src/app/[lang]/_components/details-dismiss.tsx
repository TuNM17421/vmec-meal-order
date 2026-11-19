"use client";

import { useEffect, useRef } from "react";

/**
 * Đặt trong một <details> dùng làm menu sổ xuống (menu tài khoản, ô chọn phòng…): bấm ra ngoài hoặc nhấn Esc thì đóng.
 * Hộp thoại mở từ menu gắn thẳng vào body nên bấm trong hộp thoại cũng tính là bấm ngoài; nội dung hộp thoại không bị ảnh hưởng.
 */
export function DetailsDismiss() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const d = ref.current?.closest("details");
    if (!d) return;
    const onDown = (e: PointerEvent) => {
      if (d.open && !d.contains(e.target as Node)) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !d.open) return;
      d.open = false;
      d.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return <span ref={ref} hidden />;
}
