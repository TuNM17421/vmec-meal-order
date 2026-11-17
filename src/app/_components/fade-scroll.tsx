"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Dải cuộn ngang (tab khoa): khi còn nội dung bị che bên phải thì mờ mép phải, báo cuộn được. */
export function FadeScroll({ children, className = "", label }: { children: ReactNode; className?: string; label: string }) {
  const ref = useRef<HTMLElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
  }, []);
  return (
    <div className="relative max-w-full">
      <nav ref={ref} aria-label={label} className={`no-scrollbar overflow-x-auto ${className}`}>
        {children}
      </nav>
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-y-0 right-0 w-14 rounded-r-[14px] bg-linear-to-l from-ground to-transparent transition-opacity ${more ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}
