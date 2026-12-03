"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useExtracted } from "next-intl";
import { Icon } from "@/app/[lang]/_components/icons";

const BASE = 16;
const MIN = 10;
const MAX = 24;

/**
 * Card Tổng theo món. Bình thường nằm trong tab Nấu món; bấm Toàn màn hình thì bảng phủ hết màn tablet,
 * bỏ tiêu đề và bốn số tổng, chữ tự co cho vừa một màn. Cụm nút cỡ chữ và Thoát nhỏ, mờ, nổi ở góc dưới.
 * Bảng dùng đơn vị em nên cỡ chữ của khung quyết định cỡ cả bảng.
 */
export function CookBoard({
  title,
  unit,
  children,
}: {
  title: string;
  unit: string;
  children: ReactNode;
}) {
  const t = useExtracted();
  const [full, setFull] = useState(false);
  const [size, setSize] = useState(BASE);
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const openBtn = useRef<HTMLButtonElement>(null);

  // Giảm dần cỡ chữ (tối đa 100%) đến khi bảng không còn cuộn dọc hay ngang.
  const fit = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    let v = BASE;
    el.style.fontSize = `${v}px`;
    while (
      v > MIN &&
      (el.scrollHeight > el.clientHeight + 1 ||
        el.scrollWidth > el.clientWidth + 1)
    ) {
      v -= 0.5;
      el.style.fontSize = `${v}px`;
    }
    setSize(v);
  }, []);

  const close = useCallback(() => {
    setFull(false);
    setSize(BASE);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    openBtn.current?.focus();
  }, []);

  const open = () => {
    setFull(true);
    // Màn hình thật của tablet khi trình duyệt cho phép; không được thì vẫn phủ hết khung trang.
    box.current?.requestFullscreen?.().catch(() => {});
  };

  useLayoutEffect(() => {
    if (full) fit();
  }, [full, fit]);

  useEffect(() => {
    if (!full) return;
    scroller.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && !document.fullscreenElement && close();
    // Thoát bằng phím hoặc cử chỉ của trình duyệt cũng đóng chế độ toàn màn hình.
    const onFs = () => !document.fullscreenElement && close();
    const ro = new ResizeObserver(() => fit());
    if (scroller.current) ro.observe(scroller.current);
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [full, fit, close]);

  const zoom = (d: number) =>
    setSize((v) => Math.max(MIN, Math.min(MAX, v + d)));
  const ctl =
    "inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg bg-white/15 px-2.5 text-sm font-semibold text-white hover:bg-white/25";

  return (
    <section
      ref={box}
      className={
        full ? "fixed inset-0 z-50 flex flex-col bg-surface" : "card min-w-0"
      }
      aria-labelledby="cook-title"
    >
      <div
        className={
          full
            ? "sr-only"
            : "flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-6"
        }
      >
        <div className="flex flex-col">
          <h2 id="cook-title" className="text-2xl font-bold">
            {title}
          </h2>
          <span className="meta">{unit}</span>
        </div>
        {!full && (
          <button
            ref={openBtn}
            type="button"
            onClick={open}
            className="btn btn-pri btn-sm"
          >
            <Icon name="expand" size={20} />
            {t("Toàn màn hình")}
          </button>
        )}
      </div>
      <div
        ref={scroller}
        tabIndex={full ? -1 : undefined}
        style={{ fontSize: `${size}px` }}
        className={
          full
            ? "min-h-0 flex-1 overflow-auto pb-12 outline-none"
            : "overflow-x-auto"
        }
      >
        {children}
      </div>
      {full && (
        <div
          role="toolbar"
          aria-label={t("Cỡ chữ và thoát")}
          className="fixed right-3 bottom-3 z-10 flex items-center gap-1.5 rounded-xl bg-ink/75 p-1.5 opacity-45 shadow-pop transition-opacity hover:opacity-100 focus-within:opacity-100"
        >
          <button
            type="button"
            className={ctl}
            onClick={() => zoom(-1)}
            aria-label={t("Giảm cỡ chữ")}
          >
            A−
          </button>
          <output className="num min-w-12 text-center text-sm font-bold text-white">
            {Math.round((size / BASE) * 100)}%
          </output>
          <button
            type="button"
            className={ctl}
            onClick={() => zoom(1)}
            aria-label={t("Tăng cỡ chữ")}
          >
            A+
          </button>
          <button type="button" className={ctl} onClick={fit}>
            {t("Vừa màn")}
          </button>
          <button type="button" className={ctl} onClick={close}>
            <Icon name="shrink" size={16} />
            {t("Thoát")}
          </button>
        </div>
      )}
    </section>
  );
}
