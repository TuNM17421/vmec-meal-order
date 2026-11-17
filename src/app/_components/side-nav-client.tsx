"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { NAV_COOKIE, activeNav, type NavBadges, type NavGroup, type NavItem, type NavKey, NAV_BADGE_HINT } from "@/server/nav-model";
import { Icon, type IconName } from "./icons";
import { setDrawer, useDrawer } from "./nav-drawer";

/** Số mục tối đa để thanh mở rộng có chữ ngay từ máy tính bảng ngang. */
export const FEW_ITEMS = 6;

const ICON: Record<NavKey, IconName> = {
  home: "home",
  rooms: "bed",
  ward: "chart",
  rounds: "rounds",
  trays: "tray",
  board: "grid",
  menu: "calendar",
  publish: "upload",
  dishes: "dish",
  feedback: "chat",
  staff: "user",
  qr: "qr",
  config: "sliders",
  appFeedback: "warn",
  activity: "list",
};

function Item({ item, on, badge }: { item: NavItem; on: boolean; badge?: number }) {
  return (
    <li className="relative px-2">
      {on && <span aria-hidden className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-primary" />}
      <Link
        href={item.href}
        aria-current={on ? "page" : undefined}
        title={item.label}
        className={`relative flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1.5 text-center text-[11px] leading-tight font-semibold no-underline navwide:min-h-12 navwide:flex-row navwide:justify-start navwide:gap-3 navwide:px-3 navwide:py-0 navwide:text-left navwide:text-[15px] navwide:font-medium ${
          on ? "bg-primary-soft text-primary-hover" : "text-ink hover:bg-soft"
        }`}
      >
        <Icon name={ICON[item.key]} size={24} className={on ? "" : "text-muted"} />
        <span className="navwide:hidden">{item.short}</span>
        <span className="hidden min-w-0 truncate navwide:inline">{item.label}</span>
        {badge ? (
          <span
            aria-label={`${badge} ${NAV_BADGE_HINT[item.key] ?? "việc cần xử lý"}`}
            title={`${badge} ${NAV_BADGE_HINT[item.key] ?? "việc cần xử lý"}`}
            className="num absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-d-dtd px-1.5 text-[12px] leading-none font-bold text-white navwide:static navwide:ml-auto"
          >
            {badge > 99 ? "99+" : badge}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

/** Nhóm gập được (Khoa, Bếp của quản trị): mặc định gập, tự mở khi đang ở một mục trong nhóm. */
function FoldGroup({ g, badges, active }: { g: NavGroup; badges: NavBadges; active: NavKey | null }) {
  const inside = g.items.some((it) => it.key === active);
  const [open, setOpen] = useState(inside);
  const shown = open || inside;
  const count = g.items.reduce((n, it) => n + (badges[it.key] ?? 0), 0);
  return (
    <section aria-label={g.label ?? undefined} className="flex flex-col gap-1">
      <span aria-hidden className="mx-4 border-t border-line navwide:hidden" />
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setOpen(!shown)}
        className="mx-2 flex min-h-10 items-center justify-center gap-1 rounded-lg px-1 text-[11px] font-bold tracking-wide text-muted uppercase hover:bg-soft navwide:justify-between navwide:px-3 navwide:text-[12px]"
      >
        <span>{g.label}</span>
        <span className="flex items-center gap-1.5">
          {!shown && count > 0 && (
            <span className="num hidden h-5 min-w-5 items-center justify-center rounded-full bg-d-dtd px-1.5 text-[12px] leading-none font-bold text-white navwide:flex">
              {count > 99 ? "99+" : count}
            </span>
          )}
          <Icon name="down" size={16} className={shown ? "rotate-180" : ""} />
        </span>
      </button>
      {shown && (
        <ul className="flex flex-col gap-1">
          {g.items.map((it) => (
            <Item key={it.key} item={it} on={it.key === active} badge={badges[it.key]} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Groups({ groups, badges, active }: { groups: NavGroup[]; badges: NavBadges; active: NavKey | null }) {
  return (
    <div className="flex flex-col gap-3">
      {groups.map((g, i) => g.fold ? <FoldGroup key={g.label ?? i} g={g} badges={badges} active={active} /> : (
        <section key={g.label ?? i} aria-label={g.label ?? undefined} className="flex flex-col gap-1">
          {g.label && (
            <>
              <span aria-hidden className="mx-4 border-t border-line navwide:hidden" />
              <h2 className="hidden px-5 pt-1 pb-0.5 text-[12px] font-bold tracking-wide text-muted uppercase navwide:block">{g.label}</h2>
            </>
          )}
          <ul className="flex flex-col gap-1">
            {g.items.map((it) => (
              <Item key={it.key} item={it} on={it.key === active} badge={badges[it.key]} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * Vùng cuộn của thanh trái. Còn mục nằm dưới mép (vd. Quản trị 12 mục trên màn thấp) thì hiện dải mờ ở đáy,
 * để người dùng biết cuộn xuống được.
 */
function Scroller({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    // Mở, gập nhóm làm nội dung dài ngắn đi: đo lại.
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", check);
      ro.disconnect();
    };
  }, []);
  return (
    <div className="relative min-h-0 flex-1">
      <div ref={ref} className="no-scrollbar h-full overflow-y-auto overscroll-contain py-3">
        {children}
      </div>
      <span
        aria-hidden
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-linear-to-t from-surface to-transparent transition-opacity ${more ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}

function Brand({ className = "border-b border-line" }: { className?: string }) {
  return (
    <Link href="/" className={`flex h-16 flex-none items-center justify-center gap-3 px-4 ${className} text-ink no-underline navwide:justify-start navwide:px-5`}>
      <span className="text-primary">
        <Icon name="logo" size={28} />
      </span>
      <span className="hidden truncate text-[17px] font-semibold navwide:inline">Suất ăn nội trú</span>
    </Link>
  );
}

/**
 * Thanh điều hướng trái (NV-04, NV-04b).
 *  - Điện thoại: ẩn, mở bằng nút ☰ ở thanh trên thành ngăn kéo rộng.
 *  - Máy tính bảng (768 đến 1279px): rail 76px, icon kèm nhãn ngắn.
 *  - Từ 1280px: mở rộng 248px, có nút Thu gọn (ghi vào cookie để lần sau giữ nguyên).
 */
export function SideNav({ groups, badges, collapsed: initial }: { groups: NavGroup[]; badges: NavBadges; collapsed: boolean }) {
  const pathname = usePathname();
  const active = activeNav(groups, pathname);
  const [collapsed, setCollapsed] = useState(initial);
  const drawerOpen = useDrawer();
  const few = groups.reduce((n, g) => n + g.items.length, 0) <= FEW_ITEMS;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (drawerOpen && !d.open) d.showModal();
    if (!drawerOpen && d.open) d.close();
  }, [drawerOpen]);
  // Chuyển màn thì đóng ngăn kéo.
  useEffect(() => setDrawer(false), [pathname]);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${NAV_COOKIE}=${next ? 1 : 0}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <>
      <nav
        aria-label="Điều hướng chính"
        data-open={collapsed ? undefined : ""}
        // Ít mục (Điều dưỡng, PVP, Bếp): máy tính bảng ngang (từ 1024px) cũng mở rộng có chữ.
        data-few={few ? "" : undefined}
        className="snav sticky top-0 hidden h-dvh w-[76px] flex-none flex-col border-r border-line bg-surface md:flex navwide:w-[248px] print:hidden"
      >
        <Brand />
        <Scroller>
          <Groups groups={groups} badges={badges} active={active} />
        </Scroller>
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"}
          aria-expanded={!collapsed}
          className="hidden min-h-12 flex-none items-center justify-center gap-3 border-t border-line px-5 text-[15px] font-medium text-muted hover:bg-soft xl:flex navwide:justify-start"
        >
          <Icon name="panel" size={22} className={collapsed ? "rotate-180" : ""} />
          <span className="hidden navwide:inline">Thu gọn</span>
        </button>
      </nav>

      <dialog
        ref={dialog}
        aria-label="Điều hướng chính"
        onClose={() => setDrawer(false)}
        onClick={(e) => e.target === e.currentTarget && setDrawer(false)}
        className="snav-wide m-0 h-dvh max-h-none w-[280px] max-w-[85vw] bg-surface p-0 text-ink backdrop:bg-[rgba(28,42,56,.45)] md:hidden"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-line pr-2">
            <Brand className="flex-1" />
            <button type="button" onClick={() => setDrawer(false)} aria-label="Đóng menu" className="flex size-11 items-center justify-center rounded-xl">
              <Icon name="close" />
            </button>
          </div>
          <Scroller>
            <Groups groups={groups} badges={badges} active={active} />
          </Scroller>
        </div>
      </dialog>
    </>
  );
}

/** Khung chờ tải của thanh trái, cùng cỡ để trang không nhảy. */
export function SideNavSkeleton() {
  return <div className="hidden h-dvh w-[76px] flex-none border-r border-line bg-surface md:block xl:w-[248px] print:hidden" />;
}
