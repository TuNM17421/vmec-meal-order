"use client";

import Link from "next/link";
import { usePath } from "@/app/[lang]/_components/use-path";
import { useExtracted } from "next-intl";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { NAV_COOKIE, activeNav, type NavBadges, type NavGroup, type NavItem, type NavKey, } from "@/server/nav-model";
import { Icon, type IconName } from "./icons";
import { setDrawer, useDrawer } from "./nav-drawer";

const ICON: Record<NavKey, IconName> = {
  home: "home",
  rooms: "bed",
  ward: "chart",
  rounds: "rounds",
  deliver: "cart",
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

/** Nhãn mục, nhóm và ý nghĩa số trên mục theo ngôn ngữ đang dùng (nav-model.ts giữ nhãn tiếng Việt gốc). */
function useNavText() {
  const t = useExtracted();
  const items: Record<NavKey, [label: string, short: string]> = {
    home: [t("Trang chủ"), t("Trang chủ")],
    rooms: [t("Danh sách phòng"), t("Phòng")],
    ward: [t("Tổng quan khoa"), t("Tổng quan")],
    rounds: [t("Lấy yêu cầu"), t("Lấy yêu cầu")],
    deliver: [t("Giao suất"), t("Giao suất")],
    trays: [t("Thu khay"), t("Thu khay")],
    board: [t("Bảng điều phối"), t("Điều phối")],
    menu: [t("Thực đơn tuần"), t("Thực đơn")],
    publish: [t("Đăng thực đơn"), t("Đăng")],
    dishes: [t("Danh mục món"), t("Món")],
    feedback: [t("Thu khay và phản hồi"), t("Phản hồi")],
    staff: [t("Tài khoản"), t("Tài khoản")],
    qr: [t("Phòng và mã QR"), t("Mã QR")],
    config: [t("Cấu hình"), t("Cấu hình")],
    appFeedback: [t("Phản hồi app"), t("Góp ý")],
    activity: [t("Nhật ký hoạt động"), t("Nhật ký")],
  };
  const groups: Record<string, string> = { Khoa: t("Khoa"), Bếp: t("Bếp"), "Quản trị": t("Quản trị") };
  const hints: Partial<Record<NavKey, string>> = {
    rooms: t("việc cần xử lý của khoa"),
    rounds: t("phòng chưa đặt bữa sắp tới"),
    trays: t("khay chưa thu của bữa vừa phát"),
    board: t("phiếu đổi sau giờ chốt hôm nay"),
    appFeedback: t("báo lỗi chưa xem"),
  };
  return { items, groups, hints, other: t("việc cần xử lý") };
}

/** Bản nhóm đã dịch nhãn; giữ key và href. */
function useLocalGroups(groups: NavGroup[]): NavGroup[] {
  const x = useNavText();
  return groups.map((g) => ({
    ...g,
    label: g.label && (x.groups[g.label] ?? g.label),
    items: g.items.map((it) => ({ ...it, label: x.items[it.key][0], short: x.items[it.key][1], hint: x.hints[it.key] ?? x.other })),
  }));
}

function Item({ item, on, badge }: { item: NavItem & { hint?: string }; on: boolean; badge?: number }) {
  return (
    <li className="relative px-2">
      {/* Vạch xanh bên trái: bản tĩnh lúc trang chưa chạy JS; khi NavThumb sẵn sàng thì ẩn, dùng vạch trượt chung. */}
      {on && <span aria-hidden data-nav-bar="" className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-primary" />}
      <Link
        href={item.href}
        data-nav-item=""
        aria-current={on ? "page" : undefined}
        className={`relative flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1.5 text-center text-2xs leading-tight font-semibold no-underline navwide:min-h-12 navwide:flex-row navwide:justify-start navwide:gap-3 navwide:px-3 navwide:py-0 navwide:text-left navwide:text-base navwide:font-medium ${
          on ? "bg-primary-soft text-primary-hover" : "text-ink hover:bg-soft"
        }`}
      >
        <Icon name={ICON[item.key]} size={24} className={on ? "" : "text-muted"} />
        {/* Thu gọn (rail): chỉ icon, tên mục hiện bằng tooltip khi rê chuột hoặc focus (NavTooltip); vẫn đọc được bằng trình đọc màn hình. */}
        <span data-nav-label="" className="sr-only min-w-0 truncate navwide:not-sr-only">
          {item.label}
        </span>
        {badge ? (
          <span
            aria-label={`${badge} ${item.hint}`}
            title={`${badge} ${item.hint}`}
            className="num absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-d-dtd px-1.5 text-xs leading-none font-bold text-white navwide:static navwide:ml-auto"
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
  // Mở sẵn khi đang ở một mục trong nhóm, nhưng vẫn gập được (trước đây "đang ở trong nhóm" ép luôn mở).
  const [open, setOpen] = useState(inside);
  // Vừa chuyển vào một mục của nhóm thì mở ra (chỉnh state ngay khi render, không cần effect).
  const [wasInside, setWasInside] = useState(inside);
  if (inside !== wasInside) {
    setWasInside(inside);
    if (inside) setOpen(true);
  }
  const shown = open;
  const count = g.items.reduce((n, it) => n + (badges[it.key] ?? 0), 0);
  return (
    <section aria-label={g.label ?? undefined} className="flex flex-col gap-1">
      <span aria-hidden className="mx-4 border-t border-line navwide:hidden" />
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setOpen(!shown)}
        // Thu gọn (rail): không có nút nhóm, chỉ đường kẻ mờ phân cách; các mục trong nhóm luôn hiện.
        className="mx-2 hidden min-h-10 items-center gap-1 rounded-lg text-xs font-bold tracking-wide text-muted uppercase hover:bg-soft navwide:flex navwide:justify-between navwide:px-3"
      >
        <span>{g.label}</span>
        <span className="flex items-center gap-1.5">
          {!shown && count > 0 && (
            <span className="num hidden h-5 min-w-5 items-center justify-center rounded-full bg-d-dtd px-1.5 text-xs leading-none font-bold text-white navwide:flex">
              {count > 99 ? "99+" : count}
            </span>
          )}
          <Icon name="down" size={16} className={`transition-transform duration-200 motion-reduce:transition-none ${shown ? "rotate-180" : ""}`} />
        </span>
      </button>
      <ul className={`flex flex-col gap-1 ${shown ? "" : "navwide:hidden"}`}>
        {g.items.map((it) => (
          <Item key={it.key} item={it} on={it.key === active} badge={badges[it.key]} />
        ))}
      </ul>
    </section>
  );
}

type Box = { x: number; y: number; w: number; h: number };
/**
 * Chỗ thumb lần cuối. Mỗi trang dựng thanh trái mới (trang cũ được Next giữ ẩn), nên thanh mới bắt đầu
 * từ chỗ cũ rồi trượt sang mục của trang mới; nhờ vậy thấy được chuyển động khi đổi màn.
 */
let lastBox: Box | null = null;

/**
 * Nền mục đang chọn và vạch xanh bên trái trượt sang mục vừa bấm (giống nút chuyển Seg), thay vì nhảy ngay.
 * Giảm chuyển động: không trượt (globals.css).
 */
function useNavThumb() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [anim, setAnim] = useState(false);
  const started = useRef(false);
  const place = useCallback((el?: Element | null) => {
    const root = ref.current;
    if (!root) return;
    const a = el ?? root.querySelector('a[data-nav-item][aria-current="page"]');
    for (const x of root.querySelectorAll("a[data-nav-on]")) if (x !== a) x.removeAttribute("data-nav-on");
    a?.setAttribute("data-nav-on", "");
    // Thanh đang ẩn (ngăn kéo điện thoại đóng, trang cũ Next giữ ẩn): không đo, không ghi đè chỗ cũ.
    if (!root.offsetParent) return;
    // Mục đang chọn nằm trong nhóm vừa gập: ẩn thumb.
    if (!(a instanceof HTMLElement) || !a.offsetParent) return setBox(null);
    const r = a.getBoundingClientRect();
    const c = root.getBoundingClientRect();
    const next = { x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height };
    lastBox = next;
    setBox((b) => (b && b.x === next.x && b.y === next.y && b.w === next.w && b.h === next.h ? b : next));
  }, []);
  // Lần dựng đầu: đặt thumb ở chỗ cũ (nếu có), đợi trình duyệt vẽ rồi mới trượt sang chỗ mới.
  useLayoutEffect(() => {
    let raf = 0;
    if (lastBox && ref.current?.offsetParent) {
      setBox(lastBox);
      setAnim(true);
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => {
          started.current = true;
          place();
        });
      });
    } else {
      started.current = true;
      place();
      raf = requestAnimationFrame(() => setAnim(true));
    }
    return () => cancelAnimationFrame(raf);
  }, [place]);
  useLayoutEffect(() => {
    if (started.current) place();
  });
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const ro = new ResizeObserver(() => started.current && place());
    ro.observe(root);
    return () => ro.disconnect();
  }, [place]);
  const onClickCapture = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest("a[data-nav-item]");
    if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey) place(a);
  };
  return { ref, box, anim, onClickCapture };
}

/**
 * Tooltip tên mục khi thanh thu gọn (rail): hiện bên phải icon lúc rê chuột hoặc focus bằng phím.
 * Dùng position: fixed để không bị vùng cuộn của thanh cắt mất. Thanh mở rộng có chữ thì không hiện.
 */
function useNavTooltip() {
  const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null);
  const show = (e: React.SyntheticEvent) => {
    const a = (e.target as Element).closest("a[data-nav-item]");
    const label = a?.querySelector("[data-nav-label]");
    // sr-only (position: absolute) nghĩa là đang thu gọn, chữ không hiện.
    if (!a || !label || getComputedStyle(label).position !== "absolute") return setTip(null);
    const r = a.getBoundingClientRect();
    setTip({ label: label.textContent ?? "", top: r.top + r.height / 2, left: r.right + 10 });
  };
  const hide = () => setTip(null);
  const handlers = { onPointerOver: show, onPointerLeave: hide, onFocus: show, onBlur: hide, onScrollCapture: hide, onClick: hide };
  // Gắn vào body: thanh trái là sticky (tạo lớp xếp chồng riêng) nên z-index bên trong không vượt được nội dung trang.
  const node = tip && createPortal(
    <span
      role="tooltip"
      className="nav-tip pointer-events-none fixed z-50 -translate-y-1/2 rounded-lg bg-ink px-3 py-1.5 text-sm font-semibold whitespace-nowrap text-white shadow-pop"
      style={{ top: tip.top, left: tip.left }}
    >
      {tip.label}
    </span>,
    document.body,
  );
  return { handlers, node };
}

function Groups({ groups, badges, active }: { groups: NavGroup[]; badges: NavBadges; active: NavKey | null }) {
  const { ref, box, anim, onClickCapture } = useNavThumb();
  const tip = useNavTooltip();
  return (
    <div ref={ref} onClickCapture={onClickCapture} {...tip.handlers} data-nav-thumb={box ? "ready" : undefined} className="relative flex flex-col gap-3">
      {tip.node}
      {box && (
        <>
          <span
            aria-hidden
            className={`pointer-events-none absolute top-0 left-0 rounded-xl bg-primary-soft ${anim ? "nav-thumb-anim" : ""}`}
            style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }}
          />
          <span
            aria-hidden
            className={`pointer-events-none absolute top-0 left-0 w-1 rounded-r-full bg-primary ${anim ? "nav-thumb-anim" : ""}`}
            style={{ transform: `translate(0px, ${box.y + 6}px)`, height: box.h - 12 }}
          />
        </>
      )}
      {groups.map((g, i) => g.fold ? <FoldGroup key={g.label ?? i} g={g} badges={badges} active={active} /> : (
        <section key={g.label ?? i} aria-label={g.label ?? undefined} className="flex flex-col gap-1">
          {g.label && (
            <>
              <span aria-hidden className="mx-4 border-t border-line navwide:hidden" />
              <h2 className="hidden px-5 pt-1 pb-0.5 text-xs font-bold tracking-wide text-muted uppercase navwide:block">{g.label}</h2>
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

function Brand({ className = "flex border-b border-line" }: { className?: string }) {
  const t = useExtracted();
  return (
    <Link href="/" className={`h-16 flex-none items-center justify-center gap-3 px-4 ${className} text-ink no-underline navwide:justify-start navwide:px-5`}>
      <span className="text-primary">
        <Icon name="logo" size={28} />
      </span>
      <span className="hidden truncate text-lg font-semibold navwide:inline">{t("Suất ăn nội trú")}</span>
    </Link>
  );
}

/**
 * Thanh điều hướng trái (NV-04, NV-04b).
 *  - Điện thoại: ẩn, mở bằng nút ☰ ở thanh trên thành ngăn kéo rộng.
 *  - Máy tính bảng (768 đến 1279px, cả dọc lẫn ngang): rail 76px, icon kèm nhãn ngắn.
 *  - Từ 1280px: mở rộng 248px, có nút Thu gọn (ghi vào cookie để lần sau giữ nguyên).
 */
export function SideNav({ groups: raw, badges, collapsed: initial }: { groups: NavGroup[]; badges: NavBadges; collapsed: boolean }) {
  const t = useExtracted();
  const groups = useLocalGroups(raw);
  const pathname = usePath();
  const active = activeNav(groups, pathname);
  const [collapsed, setCollapsed] = useState(initial);
  const drawerOpen = useDrawer();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (drawerOpen && !d.open) d.showModal();
    if (!drawerOpen && d.open) d.close();
  }, [drawerOpen]);
  // Chuyển màn thì đóng ngăn kéo.
  useEffect(() => setDrawer(false), [pathname]);

  const navRef = useRef<HTMLElement>(null);
  const animTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Máy tính bảng (768 đến 1279px): mặc định là rail; bấm Mở rộng thì thanh 248px nổi đè lên nội dung (data-peek),
  // không đẩy màn chính hẹp lại. Không ghi cookie: chuyển màn, bấm ra ngoài hoặc Esc là thu lại.
  // Ghi đường dẫn lúc mở: sang màn khác thì tự thu lại.
  const [peekAt, setPeekAt] = useState<string | null>(null);
  const peek = peekAt === pathname;
  const setPeek = (on: boolean) => setPeekAt(on ? pathname : null);
  const wide = useWide();
  useEffect(() => {
    if (!peek) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPeekAt(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [peek]);
  const expanded = wide ? !collapsed : peek;
  function toggle() {
    // Chuyển động chỉ khi người dùng bấm: gắn tạm lớp snav-anim (globals.css), gỡ khi xong.
    const el = navRef.current;
    if (el) {
      el.classList.add("snav-anim");
      clearTimeout(animTimer.current);
      animTimer.current = setTimeout(() => el.classList.remove("snav-anim"), 320);
    }
    if (!wide) {
      setPeek(!peek);
      return;
    }
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${NAV_COOKIE}=${next ? 1 : 0}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <>
      {peek && (
        <>
          {/* Giữ chỗ 76px của rail khi thanh nổi lên, và lớp mờ để bấm ra ngoài là thu lại. */}
          <div aria-hidden className="hidden w-[76px] flex-none md:block xl:hidden print:hidden" />
          <div aria-hidden onClick={() => setPeek(false)} className="fixed inset-0 z-30 hidden bg-scrim md:block xl:hidden print:hidden" />
        </>
      )}
      <nav
        ref={navRef}
        aria-label={t("Điều hướng chính")}
        data-open={collapsed ? undefined : ""}
        data-peek={peek ? "" : undefined}
        className="snav sticky top-0 hidden h-dvh w-[76px] flex-none flex-col border-r border-line bg-surface md:flex navwide:w-[248px] print:hidden"
      >
        {/* Thu gọn (rail): bỏ logo, mục Trang chủ lên trên cùng. */}
        <Brand className="hidden border-b border-line navwide:flex" />
        <Scroller>
          <Groups groups={groups} badges={badges} active={active} />
        </Scroller>
        <button
          type="button"
          onClick={toggle}
          aria-label={expanded ? t("Thu gọn thanh điều hướng") : t("Mở rộng thanh điều hướng")}
          aria-expanded={expanded}
          className="flex min-h-12 flex-none items-center justify-center gap-3 border-t border-line px-5 text-base font-medium text-muted hover:bg-soft navwide:justify-start"
        >
          <Icon name="panel" size={22} className={`transition-transform duration-200 motion-reduce:transition-none ${expanded ? "" : "rotate-180"}`} />
          <span className="hidden navwide:inline">{t("Thu gọn")}</span>
        </button>
      </nav>

      <dialog
        ref={dialog}
        aria-label={t("Điều hướng chính")}
        onClose={() => setDrawer(false)}
        onClick={(e) => e.target === e.currentTarget && setDrawer(false)}
        className="snav-wide m-0 h-dvh max-h-none w-[280px] max-w-[85vw] bg-surface p-0 text-ink backdrop:bg-scrim md:hidden"
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-line pr-2">
            <Brand className="flex flex-1" />
            <button type="button" onClick={() => setDrawer(false)} aria-label={t("Đóng menu")} className="flex size-11 items-center justify-center rounded-xl">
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

/** Từ 1280px (xl): thanh mở rộng nằm trong bố cục và nhớ bằng cookie; dưới đó là rail, mở rộng thì nổi đè. */
const WIDE_QUERY = "(min-width: 80rem)";
function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(WIDE_QUERY);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true,
  );
}

/** Khung chờ tải của thanh trái, cùng cỡ để trang không nhảy. */
export function SideNavSkeleton() {
  return <div className="hidden h-dvh w-[76px] flex-none border-r border-line bg-surface md:block xl:w-[248px] print:hidden" />;
}
