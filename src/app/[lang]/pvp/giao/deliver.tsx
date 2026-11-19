"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useExtracted, useLocale } from "next-intl";
import type { DeliveryRow } from "@/server/delivery";
import { tr } from "@/i18n/server-text";
import { Icon } from "@/app/[lang]/_components/icons";
import { DietBadge } from "@/app/[lang]/_components/diet";
import { Seg } from "@/app/[lang]/_components/seg";
import { AnimatePresence, CollapseItem } from "@/app/[lang]/_components/motion";
import { useOnline } from "@/app/[lang]/_components/sync-status";
import { markDeliveryAction, type DeliveryMarkResult } from "../actions";
import { markLiveSaved } from "@/app/[lang]/_components/live-refresh";

type Reason = { code: string; label: string; short: string };
type Status = DeliveryRow["status"];
/** Kết quả giao đang hiện của một phiếu (của máy chủ, hoặc vừa bấm trên máy này). */
type Mark = { status: Status; at: string | null; by: string | null; reason: string | null; note: string | null };
type Action = { orderId: number; action: "DELIVER" | "NOT_DELIVERED" | "UNDO"; reason?: string; note?: string | null };
type Queued = Action & { id: string; roomCode: string };

// ---------------------------------------------------------------- Hàng chờ khi mất mạng
// Xe đi qua chỗ sóng yếu: thao tác giữ trong máy (localStorage, chỉ mã phiếu và mã lý do), có mạng lại thì tự gửi theo thứ tự.

const QUEUE_KEY = "pvp-giao-queue-v1";
const listeners = new Set<() => void>();
let cache: Queued[] | null = null;
function readQueue(): Queued[] {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as Queued[];
  } catch {
    cache = [];
  }
  return cache;
}
function writeQueue(q: Queued[]) {
  cache = q;
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  listeners.forEach((l) => l());
}
const EMPTY: Queued[] = [];
const newId = (orderId: number) => `${orderId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
function useQueue() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    readQueue,
    () => EMPTY,
  );
}

const fromRow = (r: DeliveryRow): Mark => ({ status: r.status, at: r.at, by: r.by, reason: r.reason, note: r.note });
const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Ho_Chi_Minh" }) : "");

type Tab = "todo" | "done" | "miss" | "all";

export function Deliver({ rows, open, opensAt, reasons }: { rows: DeliveryRow[]; open: boolean; opensAt: string; reasons: Reason[] }) {
  const t = useExtracted();
  const locale = useLocale();
  const online = useOnline();
  const queue = useQueue();
  const [tab, setTab] = useState<Tab>("todo");
  // Kết quả vừa bấm trên máy này, đè lên dữ liệu máy chủ cho tới khi trang tải lại.
  const [local, setLocal] = useState<Record<number, Mark>>({});
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [ask, setAsk] = useState<DeliveryRow | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Máy chủ trả dữ liệu mới (tự cập nhật, máy khác vừa bấm): bỏ phần đè của phiếu không còn chờ gửi.
  const [seen, setSeen] = useState(rows);
  if (seen !== rows) {
    setSeen(rows);
    const waiting = new Set(readQueue().map((q) => q.orderId));
    setLocal((l) => Object.fromEntries(Object.entries(l).filter(([id]) => waiting.has(Number(id)))));
  }

  const mark = (r: DeliveryRow): Mark => local[r.orderId] ?? fromRow(r);
  const queued = new Set(queue.map((q) => q.orderId));

  const showToast = useCallback((text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  /** Ghi kết quả máy chủ trả về. Máy khác đã giao trước thì giữ người giao đầu và báo lại. */
  const apply = useCallback(
    (a: Queued, r: DeliveryMarkResult) => {
      if (!r.ok) {
        setErrors((e) => ({ ...e, [a.orderId]: r.message }));
        setLocal((l) => {
          const n = { ...l };
          delete n[a.orderId];
          return n;
        });
        return;
      }
      setErrors((e) => {
        const n = { ...e };
        delete n[a.orderId];
        return n;
      });
      setLocal((l) => ({ ...l, [a.orderId]: { ...(l[a.orderId] ?? { reason: null, note: null }), status: r.status, at: r.at, by: r.by } }));
      if (r.already) showToast(t("{room} đã được {who} giao lúc {at}", { room: a.roomCode, who: r.by ?? t("người khác"), at: hhmm(r.at) }));
    },
    [showToast, t],
  );

  // Gửi lần lượt hàng chờ; lỗi mạng thì dừng, để lần sau gửi tiếp đúng thứ tự.
  const sending = useRef(false);
  const flush = useCallback(async () => {
    if (sending.current || !navigator.onLine) return;
    sending.current = true;
    try {
      for (const item of readQueue()) {
        let r: DeliveryMarkResult;
        try {
          r = await markDeliveryAction({ orderId: item.orderId, action: item.action, reason: item.reason, note: item.note });
        } catch {
          return;
        }
        writeQueue(readQueue().filter((x) => x.id !== item.id));
        if (r.ok) markLiveSaved();
        apply(item, r);
      }
    } finally {
      sending.current = false;
    }
  }, [apply]);
  useEffect(() => {
    const iv = setInterval(flush, 15_000);
    window.addEventListener("online", flush);
    const first = setTimeout(flush, 0);
    return () => {
      clearInterval(iv);
      clearTimeout(first);
      window.removeEventListener("online", flush);
    };
  }, [flush]);

  /** Bấm một thao tác: hiện ngay, xếp vào hàng chờ, gửi khi có mạng. */
  function act(r: DeliveryRow, a: Omit<Action, "orderId">, next: Mark) {
    const prev = mark(r);
    setLocal((l) => ({ ...l, [r.orderId]: next }));
    writeQueue([...readQueue(), { ...a, orderId: r.orderId, roomCode: r.roomCode, id: newId(r.orderId) }]);
    void flush();
    return prev;
  }
  /** Đưa phiếu về trạng thái trước: còn trong hàng chờ thì rút ra, đã gửi thì gửi thao tác ngược lại. */
  function revert(r: DeliveryRow, prev: Mark) {
    const q = readQueue();
    const mine = q.filter((x) => x.orderId === r.orderId);
    if (mine.length && !sending.current) {
      writeQueue(q.filter((x) => x.orderId !== r.orderId));
      setLocal((l) => ({ ...l, [r.orderId]: prev }));
      return;
    }
    if (prev.status === "NOT_DELIVERED") act(r, { action: "NOT_DELIVERED", reason: prev.reason ?? "KHAC", note: prev.note }, prev);
    else act(r, { action: "UNDO" }, { status: null, at: null, by: null, reason: null, note: null });
  }

  function deliver(r: DeliveryRow) {
    const prev = act(r, { action: "DELIVER" }, { status: "DELIVERED", at: new Date().toISOString(), by: null, reason: null, note: null });
    showToast(t("Đã giao {room}", { room: r.roomCode }), () => revert(r, prev));
  }
  function notDelivered(r: DeliveryRow, reason: string, note: string) {
    const prev = act(r, { action: "NOT_DELIVERED", reason, note: note || null }, { status: "NOT_DELIVERED", at: new Date().toISOString(), by: null, reason, note: note || null });
    setAsk(null);
    showToast(t("{room} · chưa giao được", { room: r.roomCode }), () => revert(r, prev));
  }
  function unmark(r: DeliveryRow) {
    const prev = act(r, { action: "UNDO" }, { status: null, at: null, by: null, reason: null, note: null });
    showToast(t("Đã bỏ đánh dấu {room}", { room: r.roomCode }), () => revert(r, prev));
  }

  const counts = { todo: 0, done: 0, miss: 0, all: rows.length };
  for (const r of rows) {
    const s = mark(r).status;
    if (s === "DELIVERED") counts.done++;
    else if (s === "NOT_DELIVERED") counts.miss++;
    else counts.todo++;
  }
  const inTab = (r: DeliveryRow) => {
    const s = mark(r).status;
    return tab === "all" || (tab === "todo" ? s === null : tab === "done" ? s === "DELIVERED" : s === "NOT_DELIVERED");
  };
  // Theo thứ tự phòng trên lối đi; phòng đã giao xuống cuối.
  const shown = rows.filter(inTab).sort((a, b) => Number(mark(a).status === "DELIVERED") - Number(mark(b).status === "DELIVERED"));
  const nextId = shown.find((r) => mark(r).status === null)?.orderId;
  const reasonShort = new Map(reasons.map((r) => [r.code, r.short]));
  const tabs: { key: Tab; label: string }[] = [
    { key: "todo", label: t("Còn phải giao · {n, number}", { n: counts.todo }) },
    { key: "done", label: t("Đã giao · {n, number}", { n: counts.done }) },
    { key: "miss", label: t("Chưa giao được · {n, number}", { n: counts.miss }) },
    { key: "all", label: t("Tất cả · {n, number}", { n: counts.all }) },
  ];

  return (
    <section className="flex flex-col gap-3" aria-label={t("Danh sách giao suất")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Seg role="tablist" className="flex flex-wrap seg">
          {tabs.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={tab === x.key}
              onClick={() => setTab(x.key)}
              className={`num min-h-10 rounded-[9px] px-3.5 text-[15px] font-semibold ${tab === x.key ? "bg-surface text-primary shadow-thumb" : "text-muted"}`}
            >
              {x.label}
            </button>
          ))}
        </Seg>
        <div className="flex items-center gap-3">
          <span className="num text-base font-bold">{t("{done}/{total} phòng đã giao", { done: String(counts.done), total: String(rows.length) })}</span>
          <span className="h-2.5 w-[180px] overflow-hidden rounded-full bg-soft" aria-hidden>
            <i className="block h-full bg-ok transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${(counts.done / rows.length) * 100}%` }} />
          </span>
          {/* Sau thanh tiến độ: hiện hay ẩn cũng không đẩy dòng "x/y phòng đã giao" sang bên. */}
          {(!online || queue.length > 0) && (
            <span className={`sync ${online ? "" : "off"}`} role="status">
              {!online ? t("Ngoại tuyến · {n, plural, other {# thao tác}} chờ gửi", { n: queue.length }) : t("Đang gửi {n, plural, other {# thao tác}}…", { n: queue.length })}
            </span>
          )}
        </div>
      </div>
      {!open && (
        <p className="rounded-xl bg-primary-soft px-4 py-3 text-[15px] font-semibold text-primary-hover" role="status">
          {t("Bữa này mở giao lúc {at}. Trước giờ đó chỉ xem danh sách.", { at: opensAt })}
        </p>
      )}
      {/* Một lưới chung, mỗi hàng là subgrid: cột mã phòng rộng theo mã dài nhất, các hàng thẳng cột. */}
      {/* Khoảng cách giữa các hàng là pb-2 của CollapseItem (không dùng gap-y), để hàng rời đi co về 0 liền mạch. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 sm:grid-cols-[auto_minmax(0,1fr)_168px]">
        <AnimatePresence initial={false}>
        {shown.map((r) => {
          const m = mark(r);
          const wait = queued.has(r.orderId);
          const err = errors[r.orderId];
          const done = m.status === "DELIVERED";
          const miss = m.status === "NOT_DELIVERED";
          return (
            <CollapseItem key={r.orderId} className="col-span-full grid grid-cols-subgrid pb-2">
            <div
              className={`col-span-full grid grid-cols-subgrid items-center gap-y-2.5 rounded-ctl border-[1.5px] py-3 pr-3.5 pl-[18px] transition-colors duration-150 motion-reduce:transition-none ${
                err ? "border-danger bg-surface" : done ? "border-ok/25 bg-ok-soft/60" : miss ? "border-warn/30 bg-warn-soft" : r.orderId === nextId && open ? "border-primary bg-surface shadow-[0_0_0_4px_var(--color-primary-soft)]" : "border-line bg-surface"
              }`}
            >
              <div className="flex flex-col gap-0.5">
                <span className="num text-2xl leading-[30px] font-bold whitespace-nowrap">{r.roomCode}</span>
                {!m.status && <span className="meta">{t("Đợi phục vụ")}</span>}
              </div>
              <div className={`flex min-w-0 flex-col gap-1 ${done ? "text-muted" : ""}`}>
                <span className="text-[17px] leading-6 font-semibold">{r.dish ? tr(locale, r.dish) : t("Chỉ có suất khách")}</span>
                {r.choices.length > 0 && <span className="text-sm text-muted">{r.choices.map((c) => tr(locale, c)).join(" · ")}</span>}
                {r.guests.length > 0 && (
                  <span className="text-sm text-muted">
                    {t("Khách: {list}", { list: r.guests.map((g) => `${tr(locale, g.name)} × ${g.quantity}`).join(", ") })}
                  </span>
                )}
                <span className="flex flex-wrap items-center gap-1.5">
                  <DietBadge code={r.dietCode} name={tr(locale, r.dietName)} />
                  <span className="meta">{r.label}</span>
                  {r.restrictions.map((x) => (
                    <span key={x} className="inline-flex h-6 items-center rounded-lg bg-danger-soft px-2 text-[13px] font-bold text-danger">
                      {t("KIÊNG: {x}", { x: tr(locale, x) })}
                    </span>
                  ))}
                  {r.lateChange && <span className="inline-flex h-6 items-center rounded-lg bg-warn-soft px-2 text-[13px] font-bold text-warn">{t("Đổi sau giờ chốt")}</span>}
                </span>
              </div>
              <div className="col-span-2 flex flex-col items-stretch gap-1 sm:col-span-1 sm:items-end">
                {done ? (
                  <>
                    <span className="flex items-center gap-1.5 text-base font-bold text-ok">
                      <Icon name="check" size={22} strokeWidth={2.5} />
                      {t("Đã giao")}
                    </span>
                    <small className="num text-[13px] text-muted">
                      {wait ? t("Chờ gửi") : [hhmm(m.at), m.by].filter(Boolean).join(" · ")}
                    </small>
                    {r.collected ? (
                      <small className="text-[13px] text-muted">{t("Đã thu khay")}</small>
                    ) : (
                      open && (
                        <button type="button" className="min-h-10 text-sm font-semibold text-primary" onClick={() => unmark(r)}>
                          {t("Bỏ đánh dấu")}
                        </button>
                      )
                    )}
                  </>
                ) : miss ? (
                  <>
                    <span className="text-base font-bold text-warn">{t("Chưa giao được")}</span>
                    <small className="text-right text-[13px] text-muted">
                      {wait ? t("Chờ gửi") : [m.reason && m.reason !== "KHAC" ? reasonShort.get(m.reason) : null, m.note].filter(Boolean).join(": ") || reasonShort.get(m.reason ?? "")}
                    </small>
                    {open && (
                      <button type="button" className="min-h-10 text-sm font-semibold text-primary" onClick={() => deliver(r)}>
                        {t("Giao lại")}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!open}
                      onClick={() => deliver(r)}
                      aria-label={t("Đã giao {room}", { room: r.roomCode })}
                      className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-ctl bg-ok text-lg font-bold text-white disabled:opacity-40"
                    >
                      <Icon name="check" size={24} strokeWidth={2.5} />
                      {t("Đã giao")}
                    </button>
                    <button type="button" disabled={!open} onClick={() => setAsk(r)} className="min-h-10 text-center text-sm font-semibold text-primary disabled:text-muted">
                      {t("Không giao được")}
                    </button>
                  </>
                )}
              </div>
              {err && (
                <p role="alert" className="col-span-full text-sm text-danger">
                  {err}
                </p>
              )}
            </div>
            </CollapseItem>
          );
        })}
        </AnimatePresence>
      </div>
      {!shown.length && <p className="meta py-6 text-center">{tab === "todo" ? t("Đã giao hết phòng bữa này") : t("Chưa có phòng nào")}</p>}
      {ask && <ReasonDialog row={ask} reasons={reasons} onCancel={() => setAsk(null)} onDone={(reason, note) => notDelivered(ask, reason, note)} />}
      {toast && (
        <div role="status" className="toast fixed bottom-5 left-1/2 z-50 -translate-x-1/2 gap-4">
          <span>{toast.text}</span>
          {toast.undo && (
            <button
              type="button"
              className="min-h-10 font-bold text-toast-link"
              onClick={() => {
                toast.undo?.();
                setToast(null);
              }}
            >
              {t("Hoàn tác")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** PVP06b: lý do chưa giao được. Khay vẫn trên xe hoặc mang về bếp, không đổi tiền suất ăn. */
function ReasonDialog({ row, reasons, onCancel, onDone }: { row: DeliveryRow; reasons: Reason[]; onCancel: () => void; onDone: (reason: string, note: string) => void }) {
  const t = useExtracted();
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onCancel]);
  return (
    <>
      <button type="button" aria-label={t("Đóng")} onClick={onCancel} className="fixed inset-0 z-40 cursor-default bg-scrim" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("{room} · chưa giao được", { room: row.roomCode })}
        className="fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[min(520px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-y-auto rounded-dlg bg-surface p-6 shadow-pop"
      >
        <span className="num text-[22px] font-bold">{t("{room} · chưa giao được", { room: row.roomCode })}</span>
        <span className="text-sm text-muted">{t("Khay vẫn trên xe hoặc mang về bếp. Không đổi tiền suất ăn.")}</span>
        <div role="radiogroup" aria-label={t("Lý do")} className="flex flex-col gap-2">
          {reasons.map((r) => {
            const on = reason === r.code;
            return (
              <button
                key={r.code}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setReason(r.code)}
                className={`flex min-h-14 items-center rounded-xl px-4 text-left text-base font-semibold ${on ? "border-2 border-primary bg-primary-soft text-primary-hover" : "border-[1.5px] border-line bg-surface"}`}
              >
                {r.label}
              </button>
            );
          })}
        </div>
        {reason && (
          <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
            {reason === "KHAC" ? t("Ghi rõ lý do") : t("Ghi chú (không bắt buộc)")}
            <input value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} className="inp font-normal" />
          </label>
        )}
        <div className="mt-1.5 flex gap-2.5">
          <button type="button" onClick={onCancel} className="btn btn-ghost min-h-[52px] flex-1">
            {t("Quay lại")}
          </button>
          <button type="button" disabled={!reason || (reason === "KHAC" && !note.trim())} onClick={() => reason && onDone(reason, note.trim())} className="btn btn-pri min-h-[52px] flex-1">
            {t("Ghi lại")}
          </button>
        </div>
      </div>
    </>
  );
}
