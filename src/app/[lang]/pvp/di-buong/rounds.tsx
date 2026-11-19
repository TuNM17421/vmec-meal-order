"use client";

import { Seg } from "@/app/[lang]/_components/seg";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Meal } from "@prisma/client";
import type { WardRoom } from "@/server/rounds";
import { Icon } from "@/app/[lang]/_components/icons";
import { Collapse } from "@/app/[lang]/_components/collapse";
import { DishPhoto } from "@/app/[lang]/_components/dish-photo";
import { DietBadge, RestrictionPill } from "@/app/[lang]/_components/diet";
import { maybeConflicts, safeAlternatives, traitConflicts } from "@/server/traits";
import { useExtracted, useLocale } from "next-intl";
import { tr } from "@/i18n/server-text";
import { saveRoomAction, setRestrictionsAction, type RoomSave, type RoomSaveResult } from "../actions";
import { markLiveSaved } from "@/app/[lang]/_components/live-refresh";

type Slot = {
  meal: Meal;
  label: string;
  locked: boolean;
  cutoff: string;
  dishes: SlotDish[];
  /** Suất khách theo thực đơn Chung, giá theo bữa. */
  guestDishes: SlotDish[];
  guestPrice: number;
  /** Lựa chọn trong suất cơm (chỉ trưa, tối). */
  choices: { code: string; label: string; instead: string }[];
};
type SlotDish = { dishId: number; name: string; kind: "MAM" | "MON"; components: string[]; standing: boolean; diets: string[]; traits: string[]; tagged: boolean; maybe: string[]; photo: string | null };
type Room = Omit<WardRoom, "admission"> & { admission: NonNullable<WardRoom["admission"]>; todo: { missing: number; review: number } };
type Pick = { dishId: number; tags: string[]; choices: string[]; note: string; guests: Record<number, number> };
type Draft = Record<Meal, Pick>;

const QUEUE_KEY = "pvp-queue-v1";
type Queued = { id: string; roomCode: string; payload: RoomSave };

// ---------------------------------------------------------------- Hàng chờ khi mất mạng
// Lưu phiếu lúc mất mạng thì giữ trong máy tính bảng (localStorage, chỉ có nhãn mock, không có PII),
// có mạng lại thì tự gửi. Mọi phiếu vẫn qua khóa lạc quan nên không ghi đè bản người nhà vừa sửa.

const listeners = new Set<() => void>();
let queueCache: Queued[] | null = null;
function readQueue(): Queued[] {
  if (queueCache) return queueCache;
  try {
    queueCache = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as Queued[];
  } catch {
    queueCache = [];
  }
  return queueCache;
}
function writeQueue(q: Queued[]) {
  queueCache = q;
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  listeners.forEach((l) => l());
}
const EMPTY: Queued[] = [];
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
function useOnline() {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

function fromServer(room: Room): Draft {
  return Object.fromEntries(
    room.admission.meals.map((m) => [
      m.meal,
      {
        dishId: m.patient && m.patient.onMenu ? m.patient.dishId : 0,
        tags: m.patient?.tags ?? room.admission.restrictions,
        choices: m.patient?.choices ?? [],
        note: m.patient?.note ?? "",
        guests: Object.fromEntries(m.guests.map((g) => [g.dishId, g.quantity])),
      },
    ]),
  ) as Draft;
}

const same = (a: Pick, b: Pick) =>
  a.dishId === b.dishId &&
  [...a.tags].sort().join() === [...b.tags].sort().join() &&
  [...a.choices].sort().join() === [...b.choices].sort().join() &&
  a.note.trim() === b.note.trim() &&
  JSON.stringify(Object.entries(a.guests).filter(([, q]) => q > 0).sort()) === JSON.stringify(Object.entries(b.guests).filter(([, q]) => q > 0).sort());

export function Rounds(props: {
  deptId: number;
  date: string;
  isToday: boolean;
  slots: Slot[];
  rooms: Room[];
  tags: { code: string; label: string }[];
  /** Lần ghi kiêng khem gần nhất của từng lượt nằm viện: ngày, người ghi. */
  tagLog: Record<number, { at: string; who: string | null }>;
  initialRoom: number | null;
  initialMeal: string | null;
}) {
  const { slots, rooms, tags } = props;
  const router = useRouter();
  const tx = useExtracted();
  const locale = useLocale();
  const online = useOnline();
  const queue = useQueue();
  const [filter, setFilter] = useState<"todo" | "all">(props.initialRoom ? "all" : "todo");
  // Sau khi lưu: số bữa còn thiếu của phòng (0 là đủ). Còn thiếu thì phòng vẫn ở Cần hỏi với nhãn Thiếu n.
  const [savedLocal, setSavedLocal] = useState<Record<number, number>>({});
  const firstTodo = rooms.find((r) => r.todo.missing || r.todo.review);
  const [sel, setSel] = useState<number | null>(props.initialRoom ?? firstTodo?.roomId ?? rooms[0]?.roomId ?? null);
  const firstOpen = slots.find((s) => !s.locked && s.dishes.length)?.meal ?? "SANG";
  const [meal, setMeal] = useState<Meal>((slots.find((s) => s.meal === props.initialMeal)?.meal as Meal) ?? firstOpen);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [result, setResult] = useState<{ roomId: number; failed: { meal: string; code: string; message: string }[] } | null>(null);
  // Phòng có kiêng khem: bấm Lưu lần đầu thì hiện bước đọc lại kiêng khem, bấm lần nữa mới lưu.
  const [askTags, setAskTags] = useState<number | null>(null);
  // Ngăn bên phải: sửa kiêng khem (PVP-07c) hoặc suất khách (PVP-07d); chọn phòng (PVP-07b).
  const [sheet, setSheet] = useState<"tags" | "guests" | null>(null);
  const [picker, setPicker] = useState(false);
  const [pending, start] = useTransition();
  const tagLabel = useMemo(() => new Map(tags.map((t) => [t.code, t.label])), [tags]);

  const room = rooms.find((r) => r.roomId === sel) ?? null;
  const draft = room ? (drafts[room.roomId] ?? fromServer(room)) : null;
  const queuedRooms = new Set(queue.map((q) => q.roomCode));
  const localMissing = (r: Room) => savedLocal[r.roomId];
  const isDone = (r: Room) => queuedRooms.has(r.roomCode) || localMissing(r) === 0;
  const needsAsk = (r: Room) => !isDone(r) && (localMissing(r) !== undefined ? localMissing(r)! > 0 : r.todo.missing > 0 || r.todo.review > 0);
  const listed = rooms.filter((r) => filter === "all" || needsAsk(r) || localMissing(r) !== undefined || r.roomId === sel);

  // Gửi lại hàng chờ khi có mạng.
  const flush = useCallback(async () => {
    const q = readQueue();
    if (!q.length || !navigator.onLine) return;
    for (const item of q) {
      let r: RoomSaveResult;
      try {
        r = await saveRoomAction(item.payload);
      } catch {
        return; // vẫn chưa có mạng
      }
      writeQueue(readQueue().filter((x) => x.id !== item.id));
      if (r.ok && !r.failed.length) markLiveSaved();
      if (r.ok && r.failed.length) {
        const rr = rooms.find((x) => x.roomCode === item.roomCode);
        if (rr) setResult({ roomId: rr.roomId, failed: r.failed });
      }
    }
    router.refresh();
  }, [rooms, router]);
  useEffect(() => {
    const t = setInterval(flush, 15_000);
    window.addEventListener("online", flush);
    const first = setTimeout(flush, 0);
    return () => {
      clearInterval(t);
      clearTimeout(first);
      window.removeEventListener("online", flush);
    };
  }, [flush]);

  if (!room || !draft) {
    return <main className="p-6">{tx("Khoa chưa có bệnh nhân nào.")}</main>;
  }
  const a = room.admission;
  const mi = slots.findIndex((s) => s.meal === meal);
  const slot = slots[mi];
  const server = a.meals[mi];
  const cur = draft[meal];
  const unfit = (d: SlotDish) => d.diets.length > 0 && !d.diets.includes(a.dietCode);
  const update = (m: Meal, f: (p: Pick) => Pick) => setDrafts((s) => ({ ...s, [room.roomId]: { ...draft, [m]: f(draft[m]) } }));
  const serverDraft = fromServer(room);
  const openSlots = slots.filter((s) => !s.locked && s.dishes.length);

  // Kiêng khem của người bệnh: một hàng nhãn duy nhất, bật tắt áp cho mọi bữa còn mở.
  const activeTags = [...new Set(openSlots.flatMap((s) => draft[s.meal].tags))];
  const shownTags = activeTags.length ? activeTags : a.restrictions;
  /** Xong ở ngăn kiêng khem: áp cho mọi bữa còn mở, ghi vào hồ sơ người bệnh nếu có mạng. */
  const applyTags = (codes: string[], note: string) => {
    setAskTags(null);
    setSheet(null);
    setDrafts((s) => ({
      ...s,
      [room.roomId]: Object.fromEntries(slots.map((x) => [x.meal, x.locked || !x.dishes.length ? draft[x.meal] : { ...draft[x.meal], tags: codes, note }])) as Draft,
    }));
    const changed = [...codes].sort().join() !== [...a.restrictions].sort().join();
    if (!changed || !navigator.onLine) return;
    start(async () => {
      const r = await setRestrictionsAction({ admissionId: a.id, restrictions: codes }).catch(() => null);
      if (r?.ok) markLiveSaved();
      if (r && !r.ok) setResult({ roomId: room.roomId, failed: [{ meal: "", code: "INVALID", message: r.message }] });
    });
  };

  // Bữa sẽ gửi: chưa chốt, đã chọn món, và khác bản trên máy chủ hoặc đang cần chọn lại hoặc chưa có phiếu.
  const toSave = slots
    .map((s, i) => ({ s, i, p: draft[s.meal], m: a.meals[i] }))
    .filter(({ s, p, m }) => !s.locked && p.dishId && (!m.orderId || m.needsReview || !same(p, serverDraft[s.meal])));
  // Bữa còn thiếu: còn mở, có thực đơn, chưa chọn món (chưa có phiếu hoặc phiếu cần chọn lại).
  const missingMeals = slots.filter((s, i) => !s.locked && s.dishes.length && !draft[s.meal].dishId && (!a.meals[i].orderId || a.meals[i].needsReview));

  const order = filter === "all" ? rooms : listed;
  const idx = order.findIndex((r) => r.roomId === room.roomId);
  const next = [...order.slice(idx + 1), ...order.slice(0, Math.max(idx, 0))].find((r) => r.roomId !== room.roomId && needsAsk(r)) ?? null;

  const goto = (r: Room) => {
    setSel(r.roomId);
    setResult(null);
    setAskTags(null);
    setSheet(null);
    setPicker(false);
    const s = slots.find((x, i) => !x.locked && x.dishes.length && (!r.admission.meals[i].orderId || r.admission.meals[i].needsReview));
    setMeal(s?.meal ?? firstOpen);
  };

  const save = (confirm = false) => {
    const payload: RoomSave = {
      admissionId: a.id,
      date: props.date,
      confirm,
      meals: toSave.map(({ s, p, m }) => ({
        meal: s.meal,
        version: m.version,
        patientDishId: p.dishId,
        tags: p.tags,
        choices: s.dishes.find((d) => d.dishId === p.dishId)?.kind === "MAM" ? p.choices : [],
        note: p.note.trim() || undefined,
        guests: Object.entries(p.guests).map(([dishId, quantity]) => ({ dishId: Number(dishId), quantity })),
      })),
    };
    const done = () => {
      setSavedLocal((s) => ({ ...s, [room.roomId]: missingMeals.length }));
      setDrafts((s) => {
        const n = { ...s };
        delete n[room.roomId];
        return n;
      });
      setAskTags(null);
      if (next) goto(next);
    };
    if (!payload.meals.length) {
      if (next) goto(next);
      return;
    }
    const enqueue = () => {
      writeQueue([...readQueue(), { id: `${room.roomId}-${Date.now()}`, roomCode: room.roomCode, payload }]);
      done();
    };
    if (!navigator.onLine) return enqueue();
    start(async () => {
      let r: RoomSaveResult;
      try {
        r = await saveRoomAction(payload);
      } catch {
        return enqueue();
      }
      if (!r.ok) {
        setResult({ roomId: room.roomId, failed: [{ meal: "", code: "INVALID", message: r.message }] });
        return;
      }
      if (!r.failed.length) markLiveSaved();
      if (r.failed.length) {
        setResult({ roomId: room.roomId, failed: r.failed });
        // Bữa lưu được thì bỏ khỏi bản nháp, bữa lỗi giữ lại để sửa.
        setDrafts((s) => ({ ...s, [room.roomId]: draft }));
        return;
      }
      done();
    });
  };

  const copyToday = () =>
    setDrafts((s) => ({
      ...s,
      [room.roomId]: Object.fromEntries(
        slots.map((x) => {
          const id = a.today[x.meal];
          const ok = !x.locked && id && x.dishes.some((d) => d.dishId === id);
          return [x.meal, ok && !draft[x.meal].dishId ? { ...draft[x.meal], dishId: id } : draft[x.meal]];
        }),
      ) as Draft,
    }));
  const hasToday = !props.isToday && slots.some((x) => !x.locked && a.today[x.meal] && !draft[x.meal].dishId && x.dishes.some((d) => d.dishId === a.today[x.meal]));
  const removed = server.patient && !server.patient.onMenu ? server.patient.name : null;
  const reviewMeals = a.meals.filter((m, i) => m.needsReview && !slots[i].locked);
  const guestLines = slot.guestDishes.filter((d) => (cur.guests[d.dishId] ?? 0) > 0);
  const guestCount = guestLines.reduce((n, d) => n + cur.guests[d.dishId], 0);
  const money = (n: number) => `${n.toLocaleString(locale === "en" ? "en-US" : "vi-VN")} đ`;
  const failedHere = result?.roomId === room.roomId ? result.failed : [];
  const needsConfirm = failedHere.some((f) => f.code === "NEEDS_CONFIRMATION");
  const asking = askTags === room.roomId;
  const tagNames = shownTags.map((t) => tagLabel.get(t) ?? t);
  const clash = (d: SlotDish) => traitConflicts(d, shownTags);
  // Món chưa gắn thẻ thì không cảnh báo được theo món: chỉ những món này mới cần đọc lại kiêng khem trước khi lưu.
  const untagged = toSave.flatMap(({ s, p }) => s.dishes.filter((d) => d.dishId === p.dishId && !d.tagged).map((d) => d.name));

  // Món đang chọn trùng kiêng (chắc hoặc có thể): gợi ý món thay đã gắn thẻ, hợp kiêng và chế độ ăn.
  const pickedDish = slot.dishes.find((d) => d.dishId === cur.dishId);
  const alternatives =
    pickedDish && !unfit(pickedDish) && (clash(pickedDish).length > 0 || maybeConflicts(pickedDish, shownTags).length > 0)
      ? safeAlternatives(slot.dishes, shownTags, { dietCode: a.dietCode, except: pickedDish.dishId })
      : [];

  const tray = slot.dishes.filter((d) => d.kind === "MAM");
  const instead = tray.length ? slot.dishes.filter((d) => d.kind !== "MAM") : [];
  const plain = tray.length ? [] : slot.dishes;
  const anyPhoto = slot.dishes.some((d) => d.photo);

  const missingText = missingMeals.length ? tx("Còn thiếu {meals}", { meals: missingMeals.map((s) => s.label.toLowerCase()).join(", ") }) : "";
  const saveLabel = pending
    ? tx("Đang lưu…")
    : needsConfirm
      ? tx("Xác nhận số suất khách, lưu")
      : asking
        ? tx("Đã hỏi kiêng khem, lưu")
        : `${missingMeals.length && toSave.length ? tx("Lưu {n, plural, other {# bữa}}", { n: toSave.length }) : tx("Lưu")}, ${next ? tx("sang {code}", { code: next.roomCode }) : tx("hết phòng cần hỏi")}`;
  const onSave = () => {
    if (needsConfirm) return save(true);
    if (untagged.length && shownTags.length && !asking) return setAskTags(room.roomId);
    save();
  };

  const dishCard = (d: SlotDish, wide = false) => {
    const on = cur.dishId === d.dishId;
    const reasons = clash(d);
    const bad = unfit(d) || reasons.length > 0;
    const soft = unfit(d) ? [] : maybeConflicts(d, shownTags);
    return (
      <div
        key={d.dishId}
        className={`${wide ? "col-span-2" : ""} relative flex min-w-0 flex-col overflow-hidden rounded-[14px] border-[1.5px] bg-surface transition-[border-color,box-shadow] duration-150 ${
          bad
            ? `border-danger ${on ? "shadow-[inset_0_0_0_2px_var(--color-danger)]" : "shadow-[inset_0_0_0_0.5px_var(--color-danger)]"}`
            : on
              ? "border-primary shadow-[inset_0_0_0_1.5px_var(--color-primary)]"
              : "border-line"
        }`}
      >
        <button
          type="button"
          aria-pressed={on}
          onClick={() => {
            setAskTags(null);
            update(meal, (p) => ({ ...p, dishId: d.dishId }));
          }}
          className="flex min-w-0 flex-1 flex-col text-left"
        >
          {anyPhoto &&
            (d.photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- ảnh đã cắt sẵn đúng cỡ ở máy chủ
              <img src={d.photo} alt="" loading="lazy" className="h-[104px] w-full flex-none object-cover" />
            ) : (
              <span aria-hidden className="h-[104px] w-full flex-none bg-soft" />
            ))}
          <span className={`flex min-w-0 flex-col gap-1 px-3 pt-2.5 pb-3 ${anyPhoto ? "" : "min-h-[72px] justify-center"}`}>
            <span className={`line-clamp-2 text-base leading-[21px] font-semibold ${on && !anyPhoto ? "pr-8" : ""}`}>{tr(locale, d.name)}</span>
            {d.kind === "MAM" && <span className="text-sm text-muted">{d.components.join(" · ")}</span>}
            {bad && (
              <span className="text-[13px] font-bold text-danger">
                {[...(unfit(d) ? [tx("Không hợp {diet}", { diet: a.dietName })] : []), ...reasons.map((r) => tr(locale, r))].join(" · ")}
              </span>
            )}
            {soft.length > 0 && (
              <span className="flex items-start gap-1 text-sm font-medium text-d-dtd">
                <Icon name="warn" size={16} className="mt-0.5 flex-none" />
                <span>
                  {soft.map((r) => tr(locale, r)).join(" · ")} {tx("(AI gợi ý)")}
                </span>
              </span>
            )}
          </span>
        </button>
        {on && (
          <span aria-hidden className="absolute top-2 right-2 flex size-[30px] items-center justify-center rounded-full bg-primary text-white">
            <Icon name="check" size={18} strokeWidth={2.4} />
          </span>
        )}
        {d.kind === "MAM" && on && slot.choices.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2.5">
            <span className="meta mr-1">{tx("Đổi trong suất cơm")}</span>
            {slot.choices.map((c) => (
              <button
                key={c.code}
                type="button"
                aria-pressed={cur.choices.includes(c.code)}
                onClick={() => update(meal, (p) => ({ ...p, choices: p.choices.includes(c.code) ? p.choices.filter((x) => x !== c.code) : [...p.choices, c.code] }))}
                className="chip min-h-11 px-3.5 text-sm"
              >
                {tx("{choice} thay {instead}", { choice: tr(locale, c.label), instead: tr(locale, c.instead).toLowerCase() })}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const errors = (
    <>
      {failedHere.map((f, i) => (
        <p key={i} role="alert" className="text-sm font-semibold text-danger">
          {f.meal ? `${slots.find((s) => s.meal === f.meal)?.label}: ` : ""}
          {f.code === "VERSION_CONFLICT" ? tx("người nhà vừa sửa, bấm Tải lại để xem bản mới") : f.message}
        </p>
      ))}
      {failedHere.some((f) => f.code === "VERSION_CONFLICT") && (
        <button
          type="button"
          className="btn btn-ghost btn-sm self-start"
          onClick={() => {
            setDrafts((s) => {
              const n = { ...s };
              delete n[room.roomId];
              return n;
            });
            setResult(null);
            router.refresh();
          }}
        >
          <Icon name="refresh" size={18} />
          {tx("Tải lại phòng này")}
        </button>
      )}
    </>
  );

  const askBox = (
    <Collapse open={asking} gap={0}>
      <div role="alert" className="flex flex-col gap-1 rounded-xl border-2 border-danger bg-danger-soft px-3 py-2.5 text-[15px]">
        <b className="text-danger">{tx("Đọc lại kiêng khem trước khi lưu")}</b>
        <span>
          {tx("{tags}. Bếp chưa gắn thẻ thành phần cho {dishes}: hỏi người bệnh {n, plural, one {món này} other {các món này}} có hợp không.", { tags: tagNames.join(", "), dishes: untagged.join(", "), n: untagged.length })}
        </span>
      </div>
    </Collapse>
  );

  // Trạng thái một phòng trong bảng chọn phòng (PVP-07b).
  const roomState = (r: Room) => {
    const lm = localMissing(r);
    if (queuedRooms.has(r.roomCode)) return { text: tx("Chờ gửi"), cls: "text-ok" };
    if (lm === 0) return { text: tx("Đã lưu"), cls: "text-ok" };
    if (lm !== undefined) return { text: tx("Chưa đặt {n, plural, other {# bữa}}", { n: lm }), cls: "text-d-dtd" };
    if (r.todo.review) return { text: tx("Chọn lại"), cls: "text-d-dtd" };
    if (r.todo.missing) return { text: tx("Chưa đặt {n, plural, other {# bữa}}", { n: r.todo.missing }), cls: "text-d-dtd" };
    return { text: tx("Đủ"), cls: "text-muted" };
  };
  const askCount = rooms.filter(needsAsk).length;
  const pos = order.findIndex((r) => r.roomId === room.roomId);
  const prev = pos > 0 ? order[pos - 1] : null;
  const after = pos >= 0 ? (order[pos + 1] ?? null) : (order[0] ?? null);
  const log = props.tagLog[a.id];
  const step = (r: Room | null, label: string, icon: "left" | "right") => (
    <button
      type="button"
      disabled={!r}
      onClick={() => r && goto(r)}
      aria-label={r ? `${label}: ${r.roomCode}` : label}
      className="flex size-12 flex-none items-center justify-center rounded-xl border-[1.5px] border-line bg-surface text-ink hover:bg-soft disabled:opacity-40"
    >
      <Icon name={icon} size={22} />
    </button>
  );

  return (
    <div data-rounds className="flex min-h-0 flex-1 flex-col">
      {/* Thanh phòng: ‹ › đổi phòng, người bệnh, chế độ ăn, kiêng khem, bảng chọn phòng. */}
      <div className="relative flex flex-none flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3 sm:flex-nowrap sm:gap-3.5">
        {step(prev, tx("Phòng trước"), "left")}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 items-baseline gap-3">
            <span className="num text-[28px] leading-8 font-bold">{room.roomCode}</span>
            <span className="truncate text-[17px] text-muted">{a.label}</span>
          </span>
          <span className="flex flex-wrap items-center gap-2">
            <DietBadge code={a.dietCode} name={a.dietName} />
            {shownTags.length ? (
              <>
                {tagNames.map((n) => (
                  <RestrictionPill key={n} label={tx("KIÊNG: {x}", { x: n })} />
                ))}
                <button type="button" onClick={() => setSheet("tags")} className="min-h-11 px-1 text-[15px] font-semibold text-primary">
                  {tx("Sửa kiêng khem")}
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setSheet("tags")} className="min-h-11 px-1 text-[15px] text-muted">
                {tx("Chưa ghi kiêng khem")} · <b className="text-primary">{tx("Thêm")}</b>
              </button>
            )}
            {(!online || queue.length > 0) && (
              <span className={`sync ${online ? "" : "off"}`} role="status">
                {!online ? tx("Ngoại tuyến · {n, plural, other {# phiếu}} chờ gửi", { n: queue.length }) : tx("Đang gửi {n, plural, other {# phiếu}}…", { n: queue.length })}
              </span>
            )}
          </span>
        </div>
        <button
          type="button"
          aria-expanded={picker}
          onClick={() => setPicker((v) => !v)}
          className="order-last flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-line bg-surface px-3.5 text-base font-semibold whitespace-nowrap hover:bg-soft sm:order-none sm:w-auto"
        >
          {filter === "todo" && pos >= 0
            ? tx("Phòng {i, number}/{n, number} cần hỏi", { i: pos + 1, n: order.length })
            : tx("Phòng {i, number}/{n, number}", { i: rooms.findIndex((r) => r.roomId === room.roomId) + 1, n: rooms.length })}
          <Icon name="down" size={20} />
        </button>
        {step(after, tx("Phòng sau"), "right")}
        {picker && (
          <>
            <button type="button" aria-label={tx("Đóng")} onClick={() => setPicker(false)} className="fixed inset-0 z-30 cursor-default bg-[rgba(28,42,56,.45)]" />
            <div className="card absolute top-[calc(100%+8px)] right-4 z-40 flex max-h-[70dvh] w-[min(520px,calc(100vw-32px))] flex-col gap-2.5 overflow-y-auto rounded-[18px] p-4 shadow-[0_12px_32px_rgba(28,42,56,.3)]">
              <Seg className="flex gap-1 self-start rounded-xl bg-soft p-1" thumbClassName="bg-surface shadow-[0_1px_2px_rgba(28,42,56,.15)]">
                {(["todo", "all"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                    className={`min-h-10 rounded-[9px] px-3.5 text-[15px] font-semibold ${filter === f ? "bg-surface text-primary shadow-[0_1px_2px_rgba(28,42,56,.15)]" : "text-muted"}`}
                  >
                    {f === "todo" ? tx("Cần hỏi · {n, number}", { n: askCount }) : tx("Tất cả · {n, number}", { n: rooms.length })}
                  </button>
                ))}
              </Seg>
              {listed.map((r) => {
                const st = roomState(r);
                const on = r.roomId === room.roomId;
                return (
                  <button
                    key={r.roomId}
                    type="button"
                    aria-current={on ? "true" : undefined}
                    onClick={() => goto(r)}
                    className={`grid min-h-16 grid-cols-[110px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-4 text-left ${
                      on ? "border-[2.5px] border-primary bg-primary-soft" : "border-[1.5px] border-line bg-surface hover:bg-soft"
                    }`}
                  >
                    <span className="num text-xl font-bold">{r.roomCode}</span>
                    <span className="truncate text-base">{r.admission.label}</span>
                    <span className={`text-sm font-bold ${st.cls}`}>{st.text}</span>
                  </button>
                );
              })}
              {!listed.length && <p className="note text-[15px]">{tx("Không còn phòng nào cần hỏi. Chuyển sang Tất cả để xem lại.")}</p>}
              <span className="meta px-1">{tx("Xếp theo lối đi. Phòng đã lưu đủ ba bữa rời khỏi danh sách Cần hỏi.")}</span>
            </div>
          </>
        )}
      </div>

      <main className="flex min-w-0 flex-1 flex-col gap-3.5 px-4 py-3.5">
        <Collapse open={reviewMeals.length > 0} gap={0}>
          <div className="flex items-center gap-3 rounded-[14px] bg-d-dtd-soft px-4 py-3 text-[#7A3A00]">
            <Icon name="refresh" />
            <div className="flex flex-1 flex-col">
              <b className="text-base">
                {a.meals.some((m, i) => m.needsReview && m.patient && !m.patient.onMenu && !slots[i].locked)
                  ? tx("Bếp đã bỏ {dishes}", { dishes: a.meals.filter((m, i) => m.needsReview && m.patient && !m.patient.onMenu && !slots[i].locked).map((m) => m.patient!.name).join(", ") })
                  : tx("Chế độ ăn vừa đổi")}
              </b>
              <span className="text-sm">
                {tx("{meals} · hỏi lại người bệnh rồi lưu", { meals: reviewMeals.map((m) => slots.find((s) => s.meal === m.meal)!.label).join(", ") })}
              </span>
            </div>
          </div>
        </Collapse>

        {/* Ba ô bữa vừa là tab vừa cho thấy món đã chọn. */}
        <div className="grid grid-cols-3 gap-2.5" role="tablist">
          {slots.map((s, i) => {
            const p = draft[s.meal];
            const name = s.dishes.find((d) => d.dishId === p.dishId)?.name ?? a.meals[i].patient?.name;
            const on = s.meal === meal;
            return (
              <button
                key={s.meal}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setMeal(s.meal)}
                className={`flex min-h-[68px] min-w-0 flex-col items-start justify-center gap-1 rounded-[14px] px-4 py-2 text-left text-[15px] text-muted ${
                  on ? "border-[2.5px] border-primary bg-primary-soft" : "border-[1.5px] border-line bg-surface"
                }`}
              >
                <span>{s.label}</span>
                <b className="flex w-full min-w-0 items-center gap-1.5 text-[17px]">
                  {s.locked ? (
                    <>
                      <span className="truncate text-ink">{name ?? tx("Không đặt")}</span>
                      <Icon name="lock" size={16} className="flex-none" />
                    </>
                  ) : !s.dishes.length ? (
                    <span className="truncate">{tx("Chưa có món")}</span>
                  ) : p.dishId ? (
                    <>
                      <span className="truncate text-ink">{tr(locale, name ?? "")}</span>
                      <span className="flex-none text-ok">
                        <Icon name="check" size={18} strokeWidth={2.4} />
                      </span>
                    </>
                  ) : (
                    <span className="truncate text-d-dtd">{a.meals[i].needsReview ? tx("Chọn lại") : tx("Chưa chọn")}</span>
                  )}
                </b>
              </button>
            );
          })}
        </div>

        {slot.locked ? (
          <p className="note text-[15px]">
            {server.patient
              ? tx("{meal} đã qua giờ chốt: {dish}. Cần đổi thì báo điều dưỡng.", { meal: slot.label, dish: server.patient.name })
              : tx("{meal} đã qua giờ chốt, không đặt. Cần đổi thì báo điều dưỡng.", { meal: slot.label })}
          </p>
        ) : !slot.dishes.length ? (
          <p className="note text-[15px]">{tx("Bếp chưa đăng thực đơn bữa này.")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[15px] font-bold text-muted">{tx("Thực đơn bữa {meal} · chạm để chọn", { meal: slot.label.toLowerCase() })}</span>
              {hasToday && (
                <button type="button" onClick={copyToday} className="min-h-11 px-1 text-[15px] font-semibold text-primary">
                  {tx("Chép đơn hôm nay")}
                </button>
              )}
            </div>
            {removed && (
              <div className="flex min-h-14 items-center gap-3 rounded-[14px] border-[1.5px] border-dashed border-line bg-soft px-3 text-muted">
                <span className="flex-1 text-[17px] font-semibold line-through">{removed}</span>
                <span className="pill pill-lock">{tx("Đã bỏ")}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {tray.map((d) => dishCard(d, true))}
              {plain.map((d) => dishCard(d))}
            </div>
            {alternatives.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-[14px] border border-primary/30 bg-primary-soft/40 px-3 py-2.5">
                <span className="text-sm font-semibold">{tx("Món hợp kiêng khem:")}</span>
                {alternatives.map((d) => (
                  <button key={d.dishId} type="button" onClick={() => update(meal, (p) => ({ ...p, dishId: d.dishId }))} className="chip min-h-11 text-sm">
                    {tr(locale, d.name)}
                  </button>
                ))}
              </div>
            )}
            {instead.length > 0 && (
              <section className="flex flex-col gap-2" aria-label={tx("Món gọi thay suất cơm")}>
                <h3 className="text-base font-semibold">
                  {tx("Món gọi thay suất cơm")} <span className="meta font-normal">· {tx("không tính thêm")}</span>
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{instead.map((d) => dishCard(d))}</div>
              </section>
            )}
          </>
        )}
      </main>

      {/* Thanh lưu dính đáy: suất khách, bữa còn thiếu, nút lưu sang phòng sau. */}
      <div className="sticky bottom-0 z-10 flex flex-none flex-col gap-2 border-t border-line bg-surface px-4 py-3 shadow-[0_-2px_8px_rgba(28,42,56,.06)]">
        {errors}
        {askBox}
        <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap sm:gap-4">
          {!slot.locked && slot.dishes.length > 0 && slot.guestDishes.length > 0 && (
            guestCount ? (
              <button type="button" onClick={() => setSheet("guests")} className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border-[1.5px] border-line px-3.5 text-left text-[15px] hover:bg-soft">
                <span className="min-w-0 truncate">
                  {tx("Khách: {list}", { list: guestLines.map((d) => `${d.name} × ${cur.guests[d.dishId]}`).join(", ") })}
                  <span className="num text-muted"> · {money(guestCount * slot.guestPrice)}</span>
                </span>
                <b className="flex-none text-primary">{tx("Sửa")}</b>
              </button>
            ) : (
              <>
                <button type="button" onClick={() => setSheet("guests")} className="flex min-h-12 items-center rounded-xl border-[1.5px] border-dashed border-line px-3.5 text-base font-semibold whitespace-nowrap hover:bg-soft">
                  {tx("+ Suất khách")}
                </button>
                <span className="meta hidden md:inline">{tx("Chưa có suất khách")}</span>
              </>
            )
          )}
          <span className="ml-auto text-[15px] font-bold text-d-dtd" role="status">
            {missingText}
          </span>
          <button type="button" className="btn btn-pri min-h-[60px] w-full px-7 text-lg leading-snug whitespace-normal sm:w-auto" disabled={pending} onClick={onSave}>
            {saveLabel}
          </button>
        </div>
      </div>

      {sheet === "tags" && (
        <TagSheet
          key={room.roomId}
          roomCode={room.roomCode}
          label={a.label}
          tags={tags}
          value={shownTags}
          note={openSlots.map((s) => draft[s.meal].note).find(Boolean) ?? ""}
          log={a.restrictions.length && log ? { names: a.restrictions.map((c) => tagLabel.get(c) ?? c).join(", "), ...log } : null}
          onCancel={() => setSheet(null)}
          onDone={applyTags}
        />
      )}
      {sheet === "guests" && (
        <GuestSheet
          key={`${room.roomId}-${meal}`}
          roomCode={room.roomCode}
          slot={slot}
          guests={cur.guests}
          onCancel={() => setSheet(null)}
          onDone={(g) => {
            update(meal, (p) => ({ ...p, guests: g }));
            setSheet(null);
          }}
        />
      )}
    </div>
  );
}

/** Ngăn bên phải 520px, phủ nền mờ (PVP-07c, PVP-07d). */
function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const t = useExtracted();
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <>
      <button type="button" aria-label={t("Đóng")} onClick={onClose} className="fixed inset-0 z-40 cursor-default bg-[rgba(28,42,56,.45)]" />
      <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-y-0 right-0 z-50 flex w-[min(520px,100vw)] flex-col gap-4 overflow-y-auto bg-surface px-6 py-[22px] shadow-[-8px_0_32px_rgba(28,42,56,.25)]">
        {children}
      </div>
    </>
  );
}

/** PVP-07c: kiêng khem của người bệnh, áp cho mọi bữa; ghi chú thêm cho bếp đi kèm phiếu. */
function TagSheet(props: {
  roomCode: string;
  label: string;
  tags: { code: string; label: string }[];
  value: string[];
  note: string;
  log: { names: string; at: string; who: string | null } | null;
  onCancel: () => void;
  onDone: (codes: string[], note: string) => void;
}) {
  const t = useExtracted();
  const [codes, setCodes] = useState(props.value);
  const [note, setNote] = useState(props.note);
  return (
    <Sheet label={t("Sửa kiêng khem")} onClose={props.onCancel}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="num text-[22px] font-bold">{t("Kiêng khem · {code}", { code: props.roomCode })}</span>
        <span className="meta">{props.label}</span>
      </div>
      <span className="text-sm text-muted">{t("Áp dụng cho mọi bữa của người bệnh, bếp và điều dưỡng cùng thấy. Món trùng mục kiêng sẽ viền đỏ.")}</span>
      {props.log && (
        <div className="flex flex-col gap-2 rounded-xl bg-ground px-3.5 py-3">
          <span className="text-[13px] font-bold tracking-[.04em] text-muted uppercase">{t("Đã ghi")}</span>
          <span className="text-base font-semibold">
            {props.log.names} · <span className="num">{props.log.at}</span>
            {props.log.who && `, ${props.log.who}`}
          </span>
        </div>
      )}
      <span className="text-[13px] font-bold tracking-[.04em] text-muted uppercase">{t("Chạm để bật, tắt")}</span>
      <div className="flex flex-wrap gap-2.5">
        {props.tags.map((g) => {
          const on = codes.includes(g.code);
          return (
            <button
              key={g.code}
              type="button"
              aria-pressed={on}
              onClick={() => setCodes((c) => (on ? c.filter((x) => x !== g.code) : [...c, g.code]))}
              className={`inline-flex min-h-[52px] items-center gap-2 rounded-full px-[18px] text-base font-semibold ${
                on ? "border-2 border-danger bg-danger-soft text-danger" : "border-[1.5px] border-line bg-surface text-ink"
              }`}
            >
              {on && <Icon name="check" size={18} strokeWidth={2.4} />}
              {g.label}
            </button>
          );
        })}
      </div>
      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        {t("Ghi chú thêm cho bếp (không bắt buộc)")}
        <textarea
          value={note}
          maxLength={140}
          rows={3}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("Ví dụ: dị ứng đậu phộng")}
          className="inp min-h-20 py-3.5 font-normal"
        />
      </label>
      <div className="mt-auto flex gap-2.5">
        <button type="button" onClick={props.onCancel} className="btn btn-ghost min-h-14 flex-1">
          {t("Hủy")}
        </button>
        <button type="button" onClick={() => props.onDone(codes, note.trim())} className="btn btn-pri min-h-[60px] flex-[2] text-lg">
          {t("Xong")}
        </button>
      </div>
    </Sheet>
  );
}

/** PVP-07d: suất khách của bữa đang chọn. Phục vụ phòng nhập giúp nên không cần người nhà ký. */
function GuestSheet(props: { roomCode: string; slot: Slot; guests: Record<number, number>; onCancel: () => void; onDone: (g: Record<number, number>) => void }) {
  const t = useExtracted();
  const locale = useLocale();
  const { slot } = props;
  const [g, setG] = useState<Record<number, number>>(props.guests);
  const total = slot.guestDishes.reduce((n, d) => n + (g[d.dishId] ?? 0), 0);
  const money = (n: number) => `${n.toLocaleString(locale === "en" ? "en-US" : "vi-VN")} đ`;
  const set = (id: number, n: number) => setG((s) => ({ ...s, [id]: Math.max(0, Math.min(50, n)) }));
  return (
    <Sheet label={t("Suất khách")} onClose={props.onCancel}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[22px] font-bold">{t("Suất khách · bữa {meal}", { meal: slot.label.toLowerCase() })}</span>
        <span className="meta num">{props.roomCode}</span>
      </div>
      <span className="text-sm text-muted">{t("{price}/suất, cộng vào viện phí. Đổi bữa ở ba ô Sáng, Trưa, Tối phía sau.", { price: money(slot.guestPrice) })}</span>
      <div className="flex flex-col">
        {slot.guestDishes.map((d) => {
          const q = g[d.dishId] ?? 0;
          return (
            <div key={d.dishId} className={`flex min-h-[72px] items-center gap-3 border-b border-line py-2 ${q ? "" : "text-ink"}`}>
              <DishPhoto src={d.photo} alt={d.name} width={64} plain />
              <span className={`min-w-0 flex-1 text-[17px] font-semibold ${q ? "text-primary-hover" : ""}`}>{tr(locale, d.name)}</span>
              <span className="flex flex-none items-center gap-1">
                <button type="button" disabled={!q} onClick={() => set(d.dishId, q - 1)} aria-label={t("Bớt suất khách {dish}", { dish: d.name })} className="flex size-12 items-center justify-center rounded-xl border-[1.5px] border-line text-2xl disabled:opacity-40">
                  −
                </button>
                <b className="num w-9 text-center text-lg">{q}</b>
                <button type="button" onClick={() => set(d.dishId, q + 1)} aria-label={t("Thêm suất khách {dish}", { dish: d.name })} className="flex size-12 items-center justify-center rounded-xl border-[1.5px] border-line text-2xl text-primary">
                  +
                </button>
              </span>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between rounded-xl bg-ground px-3.5 py-3">
        <span className="text-base font-semibold">{t("{n, plural, other {# suất khách}}", { n: total })}</span>
        <b className="num text-[22px]">{money(total * slot.guestPrice)}</b>
      </div>
      {total > 10 && <span className="text-sm font-semibold text-danger">{t("Trên 10 suất, hỏi lại cho chắc")}</span>}
      <div className="mt-auto flex gap-2.5">
        <button type="button" onClick={props.onCancel} className="btn btn-ghost min-h-14 flex-1">
          {t("Hủy")}
        </button>
        <button type="button" onClick={() => props.onDone(g)} className="btn btn-pri min-h-[60px] flex-[2] text-lg">
          {total ? t("Xong · {n, plural, other {# suất}}", { n: total }) : t("Xong")}
        </button>
      </div>
    </Sheet>
  );
}
