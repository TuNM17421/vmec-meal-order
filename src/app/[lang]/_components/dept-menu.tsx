"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";
import { deptShort } from "./dept";
import { useExtracted } from "next-intl";

export type DeptMenuOption = {
  id: number;
  name: string;
  /** Chữ nhạt cạnh tên trên nút, vd. "Tầng 3". */
  aside?: string;
  /** Dòng phụ trong bảng chọn, vd. "Tầng 3 · 15 phòng". */
  sub?: string;
  /** Số trên huy hiệu cam bên phải; 0 hoặc không có thì bỏ trống. */
  count?: number;
};

/** Từ 9 khoa trở lên thì có ô tìm ở đầu bảng. */
const SEARCH_FROM = 9;

/** Bỏ dấu, chữ thường: để gõ "noi" vẫn ra "Nội". */
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase();

/**
 * Ô chọn khoa tự vẽ thay cho <select> của trình duyệt: nút mở bảng chọn (màn rộng) hoặc tấm trượt từ dưới lên
 * (màn hẹp dưới 1000px). Dùng được bằng bàn phím: mũi tên, Home/End, Enter, Esc, gõ chữ đầu để nhảy.
 * size="bar" cho thanh trên, "field" cho ô trong form.
 */
export function DeptMenu({
  value,
  options,
  onPick,
  label: labelProp,
  countHint: countHintProp,
  size = "bar",
}: {
  value: number;
  options: DeptMenuOption[];
  onPick: (id: number) => void;
  label?: string;
  countHint?: string;
  size?: "bar" | "field";
}) {
  const t = useExtracted();
  const label = labelProp ?? t("Chọn khoa");
  const countHint = countHintProp ?? t("việc cần xử lý");
  const uid = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(value);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const current = options.find((o) => o.id === value) ?? options[0];
  const searchable = options.length >= SEARCH_FROM;
  const shown = useMemo(() => {
    const q = fold(query.trim());
    return q ? options.filter((o) => fold(o.name).includes(q) || fold(o.sub ?? "").includes(q)) : options;
  }, [options, query]);

  const close = useCallback((focusButton = true) => {
    setOpen(false);
    setQuery("");
    if (focusButton) btnRef.current?.focus();
  }, []);

  const place = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    // Bám mép trái nút, không tràn khỏi màn bên phải.
    setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - 340 - 8)) });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    (searchable ? searchRef.current : listRef.current)?.focus();
  }, [open, place, searchable]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !btnRef.current?.contains(t)) close(false);
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, close, place]);

  useEffect(() => {
    if (open) document.getElementById(`${uid}-o${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, uid]);

  if (!current) return null;

  const nameSize = size === "bar" ? "text-lg" : "text-base";
  if (options.length < 2) {
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        <span className={`truncate font-semibold ${nameSize}`}>{current.name}</span>
        {current.aside && <span className="hidden shrink-0 text-sm text-muted sm:inline">{current.aside}</span>}
      </span>
    );
  }

  const pick = (id: number) => {
    close();
    if (id !== value) onPick(id);
  };

  const openMenu = (start = value) => {
    setActive(start);
    setOpen(true);
  };

  const move = (delta: number | "first" | "last") => {
    if (!shown.length) return;
    const i = shown.findIndex((o) => o.id === active);
    const next = delta === "first" ? 0 : delta === "last" ? shown.length - 1 : Math.min(shown.length - 1, Math.max(0, (i < 0 ? -1 : i) + delta));
    setActive(shown[next].id);
  };

  /** Gõ chữ đầu để nhảy: so với tên ngắn ("Ngoại") rồi tên đầy đủ, gõ liền nhau trong 0,7 giây thì nối lại. */
  const typeahead = (key: string) => {
    const now = Date.now();
    const t = typed.current;
    t.text = now - t.at < 700 ? t.text + key : key;
    t.at = now;
    const q = fold(t.text);
    const i = Math.max(0, shown.findIndex((o) => o.id === active));
    const ordered = t.text.length === 1 ? [...shown.slice(i + 1), ...shown.slice(0, i + 1)] : shown;
    const hit = ordered.find((o) => fold(deptShort(o.name)).startsWith(q)) ?? ordered.find((o) => fold(o.name).startsWith(q));
    if (hit) setActive(hit.id);
  };

  const onKey = (e: KeyboardEvent) => {
    const inSearch = e.target === searchRef.current;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        move(1);
        break;
      case "ArrowUp":
        e.preventDefault();
        move(-1);
        break;
      case "Home":
        if (inSearch) return;
        e.preventDefault();
        move("first");
        break;
      case "End":
        if (inSearch) return;
        e.preventDefault();
        move("last");
        break;
      case "Enter":
      case " ":
        if (e.key === " " && inSearch) return;
        e.preventDefault();
        if (shown.some((o) => o.id === active)) pick(active);
        break;
      case "Escape":
        e.preventDefault();
        close();
        break;
      case "Tab":
        close(false);
        break;
      default:
        if (!inSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(e.key);
    }
  };

  const listId = `${uid}-list`;
  const activeId = shown.some((o) => o.id === active) ? `${uid}-o${active}` : undefined;

  const panel = (
    <>
      {/* Màn hẹp: nền tối phía sau tấm trượt. */}
      <div aria-hidden className="fixed inset-0 z-40 hidden bg-ink/40 max-[999px]:block" />
      <div
        ref={panelRef}
        onKeyDown={onKey}
        style={pos ? { top: pos.top, left: pos.left } : undefined}
        className="fixed z-50 flex w-[340px] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_12px_32px_rgb(28_42_56/0.16),0_2px_6px_rgb(28_42_56/0.08)] max-[999px]:inset-x-0 max-[999px]:top-auto! max-[999px]:bottom-0 max-[999px]:left-0! max-[999px]:max-h-[80dvh] max-[999px]:w-full max-[999px]:rounded-b-none max-[999px]:pb-[env(safe-area-inset-bottom)]"
      >
        <div aria-hidden className="mx-auto mt-2 hidden h-1.5 w-10 rounded-full bg-line max-[999px]:block" />
        <div className="flex items-center justify-between px-4 pt-3 pb-2">
          <span id={`${uid}-title`} className="text-[13px] font-semibold tracking-wide text-muted uppercase">
            {label}
          </span>
          <button type="button" onClick={() => close()} className="hidden size-10 place-items-center rounded-full text-muted max-[999px]:grid" aria-label={t("Đóng")}>
            <Icon name="close" size={22} />
          </button>
        </div>
        {searchable && (
          <div className="px-3 pb-2">
            <label className="flex items-center gap-2 rounded-xl border border-line bg-ground px-3 focus-within:border-primary">
              <Icon name="search" size={18} className="text-muted" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  const q = fold(e.target.value.trim());
                  const first = options.find((o) => !q || fold(o.name).includes(q) || fold(o.sub ?? "").includes(q));
                  if (first) setActive(first.id);
                }}
                placeholder={t("Tìm khoa")}
                aria-label={t("Tìm khoa")}
                aria-controls={listId}
                aria-activedescendant={activeId}
                className="min-h-11 min-w-0 flex-1 bg-transparent text-base outline-none"
              />
            </label>
          </div>
        )}
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={`${uid}-title`}
          aria-activedescendant={searchable ? undefined : activeId}
          className="flex max-h-[min(420px,60dvh)] flex-col gap-0.5 overflow-y-auto px-2 pb-2 outline-none max-[999px]:max-h-none"
        >
          {shown.map((o) => {
            const on = o.id === value;
            const hi = o.id === active;
            return (
              <div
                key={o.id}
                id={`${uid}-o${o.id}`}
                role="option"
                aria-selected={on}
                onPointerMove={() => setActive(o.id)}
                onClick={() => pick(o.id)}
                className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 ${on ? "bg-primary-soft text-primary" : hi ? "bg-soft" : ""} ${
                  hi ? "outline-2 -outline-offset-2 outline-primary/40" : ""
                }`}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-base font-semibold">{o.name}</span>
                  {o.sub && <span className={`text-[13px] ${on ? "text-primary/80" : "text-muted"}`}>{o.sub}</span>}
                </span>
                {o.count ? (
                  <span
                    title={`${o.count} ${countHint}`}
                    aria-label={`${o.count} ${countHint}`}
                    className="num flex h-6 min-w-6 items-center justify-center rounded-full bg-d-dtd px-2 text-[13px] leading-none font-bold text-white"
                  >
                    {o.count > 99 ? "99+" : o.count}
                  </span>
                ) : null}
                <span className="grid w-6 place-items-center">{on && <Icon name="check" size={20} />}</span>
              </div>
            );
          })}
          {!shown.length && <p className="meta px-3 py-4">{t("Không có khoa nào khớp “{q}”.", { q: query.trim() })}</p>}
        </div>
      </div>
    </>
  );

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${label}: ${current.name}${current.aside ? `, ${current.aside}` : ""}`}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            openMenu();
          }
        }}
        className={`group inline-flex h-12 max-w-full min-w-0 shrink-0 items-center gap-2.5 rounded-[14px] border border-line bg-surface pr-2 pl-4 text-left transition-shadow hover:border-muted/50 aria-expanded:border-primary aria-expanded:shadow-[0_0_0_1px_var(--color-primary),0_0_0_5px_rgb(26_115_232/0.16)] ${
          size === "bar" ? "max-w-[min(62vw,380px)]" : "w-full max-w-[420px]"
        }`}
      >
        <span className={`min-w-0 truncate font-semibold ${nameSize}`}>{current.name}</span>
        {current.aside && <span className="hidden shrink-0 text-sm text-muted sm:inline">{current.aside}</span>}
        <span aria-hidden className="ml-auto grid size-7 shrink-0 place-items-center rounded-lg bg-soft text-muted transition-transform group-aria-expanded:rotate-180">
          <Icon name="down" size={18} />
        </span>
      </button>
      {open && createPortal(panel, document.body)}
    </>
  );
}
