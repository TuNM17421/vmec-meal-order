"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";

// Nút chuyển dạng nhiều nấc (Hôm nay / Ngày mai, Tất cả / Cần hỏi, VI | EN…): một nền "thumb" trượt dưới nấc đang chọn.
// Nấc đang chọn nhận ra qua aria-selected, aria-pressed, aria-current hoặc ô radio đã chọn bên trong, nên
// các nấc giữ nguyên Link hay button như cũ. Bấm một Link thì thumb trượt ngay, không đợi trang mới.
// Thumb chỉ chuyển động sau lần đặt chỗ đầu tiên; prefers-reduced-motion thì không chuyển động (globals.css).

const ACTIVE = [
  ':scope > [aria-selected="true"]',
  ':scope > [aria-pressed="true"]',
  ':scope > [aria-current="page"]',
  ':scope > [aria-current="true"]',
  ':scope > [aria-current="date"]',
  ":scope > :has(input:checked)",
].join(", ");

type Box = { x: number; y: number; w: number; h: number; r: string };

export function Seg({
  as: Tag = "div",
  className = "",
  thumbClassName = "bg-surface shadow-thumb",
  children,
  ...rest
}: { as?: "div" | "nav" | "span"; className?: string; thumbClassName?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  const ref = useRef<HTMLElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [anim, setAnim] = useState(false);

  const place = useCallback((el?: Element | null) => {
    const root = ref.current;
    if (!root) return;
    const a = el ?? root.querySelector(ACTIVE);
    // Đánh dấu nấc thumb đang nằm dưới (kể cả lúc Link vừa bấm còn đang tải) để tô chữ theo thumb (.seg-solid).
    for (const c of root.children) if (c !== a) c.removeAttribute("data-seg-on");
    a?.setAttribute("data-seg-on", "");
    const next = a instanceof HTMLElement ? { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight, r: getComputedStyle(a).borderRadius } : null;
    setBox((b) => (b && next && b.x === next.x && b.y === next.y && b.w === next.w && b.h === next.h && b.r === next.r ? b : next));
  }, []);

  // Sau mỗi lần vẽ lại (đổi nấc từ state của cha) thì đặt lại chỗ.
  useLayoutEffect(() => place());

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const mo = new MutationObserver(() => place());
    mo.observe(root, { subtree: true, attributes: true, attributeFilter: ["aria-selected", "aria-pressed", "aria-current", "class"] });
    const ro = new ResizeObserver(() => place());
    ro.observe(root);
    const onChange = () => place();
    root.addEventListener("change", onChange);
    const raf = requestAnimationFrame(() => setAnim(true));
    return () => {
      mo.disconnect();
      ro.disconnect();
      root.removeEventListener("change", onChange);
      cancelAnimationFrame(raf);
    };
  }, [place]);

  return (
    <Tag
      ref={ref as never}
      {...rest}
      data-seg={box ? "ready" : ""}
      className={`relative ${className}`}
      onClickCapture={(e) => {
        rest.onClickCapture?.(e);
        // Link điều hướng: trượt ngay theo nấc vừa bấm.
        const item = [...(ref.current?.children ?? [])].find((c) => c !== e.target && c.contains(e.target as Node)) ?? (e.target as Element);
        if (item instanceof HTMLAnchorElement && item.parentElement === ref.current) place(item);
      }}
    >
      {box && (
        <span
          aria-hidden
          data-seg-thumb=""
          className={`pointer-events-none absolute top-0 left-0 ${anim ? "seg-anim" : ""} ${thumbClassName}`}
          style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h, borderRadius: box.r }}
        />
      )}
      {children}
    </Tag>
  );
}
