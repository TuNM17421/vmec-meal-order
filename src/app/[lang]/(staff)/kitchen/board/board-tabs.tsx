"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useExtracted } from "next-intl";
import { Seg } from "@/app/[lang]/_components/seg";

/**
 * Bảng điều phối tách theo tác vụ: Nấu món, Chưa đặt, Kiêng khem & ghi chú, Đổi sau chốt.
 * Tab đang mở nằm trong query ?tab= (bỏ trống là Nấu món) để tải lại, chia sẻ URL và Back/Forward đúng.
 * Đổi tab chỉ đẩy lịch sử trình duyệt (pushState), không tải lại dữ liệu: các tab đã có sẵn từ máy chủ.
 * Đổi sau chốt hiếm khi có: chưa có lượt nào thì trang không đưa tab đó vào; URL đang trỏ tới tab ẩn thì mở tab đầu.
 */
const TABS = ["cooking", "unordered", "diets", "changes"] as const;
export type BoardTab = (typeof TABS)[number];

export function useBoardTab(): BoardTab {
  const v = useSearchParams().get("tab");
  return TABS.find((t) => t === v) ?? "cooking";
}

function selectTab(tab: BoardTab, current: URLSearchParams) {
  const p = new URLSearchParams(current.toString());
  if (tab === "cooking") p.delete("tab");
  else p.set("tab", tab);
  const q = p.toString();
  window.history.pushState(null, "", q ? `?${q}` : window.location.pathname);
}

export function BoardTabs({
  tabs,
  panels,
}: {
  tabs: { id: BoardTab; label: string; count: string; attention?: boolean }[];
  panels: Record<BoardTab, ReactNode>;
}) {
  const t = useExtracted();
  const sp = useSearchParams();
  const requested = useBoardTab();
  const active = tabs.some((x) => x.id === requested) ? requested : tabs[0].id;
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Mũi tên trái/phải, Home/End chuyển tiêu điểm giữa các tab; Enter/Space mở tab (kích hoạt thủ công).
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const i = tabs.findIndex((x) => x.id === (document.activeElement as HTMLElement | null)?.dataset.tab);
    if (i < 0) return;
    const n = tabs.length;
    const to = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    refs.current[tabs[to].id]?.focus();
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Seg role="tablist" aria-label={t("Nhóm công việc")} className="seg flex flex-wrap self-start" onKeyDown={onKey}>
        {tabs.map((x) => (
          <button
            key={x.id}
            ref={(el) => {
              refs.current[x.id] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${x.id}`}
            data-tab={x.id}
            aria-selected={x.id === active}
            aria-controls={`panel-${x.id}`}
            tabIndex={x.id === active ? 0 : -1}
            onClick={() => x.id !== requested && selectTab(x.id, sp)}
            className={`relative z-10 flex min-h-12 items-center gap-2 rounded-xl px-4 text-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${x.id === active ? "text-primary-hover" : "text-muted"}`}
          >
            {x.label}
            <span className={`num rounded-full px-2 py-0.5 text-base ${x.attention ? "bg-d-dtd-soft text-d-dtd" : x.id === active ? "bg-primary-soft" : "bg-surface/70"}`}>{x.count}</span>
          </button>
        ))}
      </Seg>
      {tabs.map((x) => (
        <div
          key={x.id}
          role="tabpanel"
          id={`panel-${x.id}`}
          aria-labelledby={`tab-${x.id}`}
          hidden={x.id !== active}
          tabIndex={-1}
          className="min-w-0 focus:outline-none"
        >
          {panels[x.id]}
        </div>
      ))}
    </div>
  );
}
