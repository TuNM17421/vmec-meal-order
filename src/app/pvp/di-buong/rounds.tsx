"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Meal } from "@prisma/client";
import type { WardRoom } from "@/server/rounds";
import { Icon } from "@/app/_components/icons";
import { Collapse } from "@/app/_components/collapse";
import { AnimatedCard, AnimatedList } from "@/app/_components/motion";
import { DishPhoto } from "@/app/_components/dish-photo";
import { DietBadge, dietStyle } from "@/app/_components/diet";
import { maybeConflicts, safeAlternatives, traitConflicts } from "@/server/traits";
import { saveRoomAction, type RoomSave, type RoomSaveResult } from "../actions";

type Slot = {
  meal: Meal;
  label: string;
  locked: boolean;
  cutoff: string;
  dishes: SlotDish[];
  /** Suất khách theo thực đơn Chung, giá theo bữa. */
  guestDishes: SlotDish[];
  guestPrice: number;
  /** Lựa chọn trong mâm (chỉ trưa, tối). */
  choices: { code: string; label: string; instead: string }[];
};
type SlotDish = { dishId: number; name: string; kind: "MAM" | "MON"; components: string[]; standing: boolean; diets: string[]; traits: string[]; tagged: boolean; maybe: string[]; photo: string | null };
type Room = Omit<WardRoom, "admission"> & { admission: NonNullable<WardRoom["admission"]>; todo: { missing: number; review: number } };
type Pick = { dishId: number; tags: string[]; choices: string[]; guests: Record<number, number> };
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
        guests: Object.fromEntries(m.guests.map((g) => [g.dishId, g.quantity])),
      },
    ]),
  ) as Draft;
}

const same = (a: Pick, b: Pick) =>
  a.dishId === b.dishId &&
  [...a.tags].sort().join() === [...b.tags].sort().join() &&
  [...a.choices].sort().join() === [...b.choices].sort().join() &&
  JSON.stringify(Object.entries(a.guests).filter(([, q]) => q > 0).sort()) === JSON.stringify(Object.entries(b.guests).filter(([, q]) => q > 0).sort());

export function Rounds(props: {
  deptId: number;
  date: string;
  isToday: boolean;
  slots: Slot[];
  rooms: Room[];
  tags: { code: string; label: string }[];
  initialRoom: number | null;
  initialMeal: string | null;
}) {
  const { slots, rooms, tags } = props;
  const router = useRouter();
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
  const [addGuest, setAddGuest] = useState(false);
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
    return <main className="p-6">Khoa chưa có bệnh nhân nào.</main>;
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
  const toggleTag = (code: string) => {
    const on = shownTags.includes(code);
    setAskTags(null);
    setDrafts((s) => ({
      ...s,
      [room.roomId]: Object.fromEntries(
        slots.map((x) => {
          const p = draft[x.meal];
          if (x.locked || !x.dishes.length) return [x.meal, p];
          const base = p.tags.length ? p.tags : shownTags;
          return [x.meal, { ...p, tags: on ? base.filter((t) => t !== code) : [...new Set([...base, code])] }];
        }),
      ) as Draft,
    }));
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
    setAddGuest(false);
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
  const byDiet = () =>
    setDrafts((s) => ({
      ...s,
      [room.roomId]: Object.fromEntries(
        slots.map((x) => {
          const d = x.dishes.find((y) => !unfit(y));
          return [x.meal, !x.locked && d && !draft[x.meal].dishId ? { ...draft[x.meal], dishId: d.dishId } : draft[x.meal]];
        }),
      ) as Draft,
    }));
  const hasToday = !props.isToday && slots.some((x) => !x.locked && a.today[x.meal] && !draft[x.meal].dishId && x.dishes.some((d) => d.dishId === a.today[x.meal]));
  const canByDiet = openSlots.some((x) => !draft[x.meal].dishId && x.dishes.some((d) => !unfit(d)));
  const removed = server.patient && !server.patient.onMenu ? server.patient.name : null;
  const reviewMeals = a.meals.filter((m, i) => m.needsReview && !slots[i].locked);
  const guestCount = Object.values(cur.guests).reduce((n, q) => n + q, 0);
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

  const missingText = missingMeals.length ? `Còn thiếu bữa ${missingMeals.map((s) => s.label.toLowerCase()).join(", ")}` : "";
  const saveLabel = pending
    ? "Đang lưu…"
    : needsConfirm
      ? "Xác nhận số suất khách, lưu"
      : asking
        ? "Đã hỏi kiêng khem, lưu"
        : `Lưu${missingMeals.length && toSave.length ? ` ${toSave.length} bữa` : ""}, ${next ? `sang phòng ${next.roomCode}` : "hết phòng cần hỏi"}`;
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
        className={`${wide ? "col-span-2" : ""} flex min-w-0 flex-col rounded-[14px] border-[1.5px] transition-[border-color,box-shadow] duration-150 ${
          bad
            ? `border-danger bg-[#FFFBFA] ${on ? "shadow-[inset_0_0_0_2px_var(--color-danger)]" : "shadow-[inset_0_0_0_0.5px_var(--color-danger)]"}`
            : on
              ? "border-primary bg-surface shadow-[inset_0_0_0_1.5px_var(--color-primary)]"
              : "border-line bg-surface"
        }`}
      >
        <button
          type="button"
          aria-pressed={on}
          onClick={() => {
            setAskTags(null);
            update(meal, (p) => ({ ...p, dishId: d.dishId }));
          }}
          className="flex min-h-[80px] min-w-0 items-center gap-3 p-3 text-left text-[17px] leading-tight font-semibold"
        >
          {anyPhoto && <DishPhoto src={d.photo} alt={d.name} width={64} plain />}
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="line-clamp-2">{d.name}</span>
            {d.kind === "MAM" && <span className="text-[15px] font-normal text-muted">{d.components.join(" · ")}</span>}
            {bad && (
              <span className="flex items-center gap-1 text-sm font-medium text-danger">
                <Icon name="warn" size={16} />
                {[...(unfit(d) ? [`Không hợp ${a.dietName}`] : []), ...reasons].join(" · ")}
              </span>
            )}
            {soft.length > 0 && (
              <span className="flex items-start gap-1 text-sm font-medium text-d-dtd">
                <Icon name="warn" size={16} className="mt-0.5 flex-none" />
                <span>{soft.join(" · ")} (AI gợi ý)</span>
              </span>
            )}
          </span>
          {on && (
            <span className="flex size-7 flex-none items-center justify-center rounded-full bg-primary text-white">
              <Icon name="check" size={18} />
            </span>
          )}
        </button>
        {d.kind === "MAM" && on && slot.choices.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2.5">
            <span className="meta mr-1">Đổi trong mâm</span>
            {slot.choices.map((c) => (
              <button
                key={c.code}
                type="button"
                aria-pressed={cur.choices.includes(c.code)}
                onClick={() => update(meal, (p) => ({ ...p, choices: p.choices.includes(c.code) ? p.choices.filter((x) => x !== c.code) : [...p.choices, c.code] }))}
                className="chip min-h-11 px-3.5 text-sm"
              >
                {c.label} thay {c.instead.toLowerCase()}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  // Tóm tắt ba bữa, dùng ở cột phiếu (màn rộng) và thanh lưu dính đáy (màn hẹp).
  const mealState = (s: Slot, i: number) => {
    const p = draft[s.meal];
    const name = s.dishes.find((d) => d.dishId === p.dishId)?.name ?? a.meals[i].patient?.name;
    const bad = s.dishes.find((d) => d.dishId === p.dishId && (unfit(d) || clash(d).length > 0));
    const pill = s.locked ? (
      <span className="pill pill-lock">
        <Icon name="lock" size={14} />
      </span>
    ) : !s.dishes.length ? (
      <span className="pill pill-lock">Chưa có món</span>
    ) : !p.dishId ? (
      <span className="pill pill-todo">{a.meals[i].needsReview ? "Chọn lại" : "Chưa"}</span>
    ) : bad ? (
      <span className="pill pill-warn">Xem lại</span>
    ) : (
      <span className="pill bg-ok-soft text-ok">
        <Icon name="check" size={14} />
      </span>
    );
    return { p, name, pill };
  };

  const errors = (
    <>
      {failedHere.map((f, i) => (
        <p key={i} role="alert" className="text-sm text-danger">
          {f.meal ? `${slots.find((s) => s.meal === f.meal)?.label}: ` : ""}
          {f.code === "VERSION_CONFLICT" ? "người nhà vừa sửa, bấm Tải lại để xem bản mới" : f.message}
        </p>
      ))}
      {failedHere.some((f) => f.code === "VERSION_CONFLICT") && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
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
          Tải lại phòng này
        </button>
      )}
    </>
  );
  const askBox = (
    <Collapse open={asking} gap={0}>
      <div role="alert" className="flex flex-col gap-1 rounded-xl border-2 border-danger bg-danger-soft px-3 py-2.5 text-[15px]">
        <b className="text-danger">Đọc lại kiêng khem trước khi lưu</b>
        <span>
          {tagNames.join(", ")}. Bếp chưa gắn thẻ thành phần cho {untagged.join(", ")}: hỏi người bệnh {untagged.length > 1 ? "các món này" : "món này"} có hợp không.
        </span>
      </div>
    </Collapse>
  );
  const saveButton = (
    <button type="button" className="btn btn-pri min-h-16 w-full text-lg leading-snug whitespace-normal" disabled={pending} onClick={onSave}>
      {saveLabel}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-4 lg:flex-row lg:items-start">
      <nav aria-label="Phòng cần hỏi" className="flex flex-none flex-col gap-2 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-64px-2rem)] lg:w-[270px] lg:overflow-y-auto">
        <div className="grid grid-cols-2 gap-1 rounded-[14px] bg-soft p-1">
          {(["todo", "all"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`min-h-12 rounded-[11px] text-[15px] font-semibold ${filter === f ? "bg-surface text-ink shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"}`}
            >
              {f === "todo" ? `Cần hỏi ${rooms.filter(needsAsk).length}` : "Tất cả"}
            </button>
          ))}
        </div>
        <AnimatedList key={filter} as="div" className="list-in flex flex-col gap-2">
          {listed.map((r) => {
            const on = r.roomId === room.roomId;
            const done = isDone(r);
            const lm = localMissing(r);
            // Bếp không nấu suất mặc định: phòng còn bữa chưa đặt được tô cam để đi hỏi trước.
            const unordered = !queuedRooms.has(r.roomCode) && (lm !== undefined ? lm > 0 : r.todo.missing > 0);
            const pill = queuedRooms.has(r.roomCode) ? (
              <span className="pill bg-ok-soft text-ok">Chờ gửi</span>
            ) : lm === 0 ? (
              <span className="pill bg-ok-soft text-ok">Đã lưu</span>
            ) : lm !== undefined ? (
              <span className="pill pill-warn">Chưa đặt {lm} bữa</span>
            ) : r.todo.review ? (
              <span className="pill pill-warn">Chọn lại</span>
            ) : r.todo.missing ? (
              <span className="pill pill-warn">Chưa đặt {r.todo.missing} bữa</span>
            ) : (
              <span className="pill pill-lock">Đủ</span>
            );
            return (
              <button
                key={r.roomId}
                type="button"
                onClick={() => goto(r)}
                aria-pressed={on}
                className={`relative flex min-h-[76px] w-full flex-none flex-col gap-1.5 overflow-hidden rounded-[14px] border-[1.5px] bg-surface py-3 pr-3.5 pl-[18px] text-left ${
                  on ? "border-primary shadow-[inset_0_0_0_1.5px_var(--color-primary)]" : unordered ? "border-dashed border-d-dtd" : "border-line"
                } ${done && !on ? "bg-soft opacity-75" : unordered ? "bg-warn-soft" : ""}`}
              >
                <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${dietStyle(r.admission.dietCode).bar}`} />
                <span className="flex w-full min-w-0 items-baseline justify-between gap-2">
                  <b className="num shrink-0 text-[22px]">{r.roomCode}</b>
                  <span className="meta min-w-0 truncate" title={r.admission.label}>
                    {r.admission.label}
                  </span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <DietBadge code={r.admission.dietCode} name={r.admission.dietName} />
                  {pill}
                </span>
              </button>
            );
          })}
        </AnimatedList>
        {!listed.length && <p className="note text-[15px]">Không còn phòng nào cần hỏi. Chuyển sang Tất cả để xem lại.</p>}
      </nav>

      <main className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="num text-2xl font-semibold">Phòng {room.roomCode}</span>
          <span className="meta">{a.label}</span>
          <DietBadge code={a.dietCode} name={a.dietName} large />
          {(!online || queue.length > 0) && (
            <span className={`sync ml-auto ${online ? "" : "off"}`} role="status">
              {!online ? `Ngoại tuyến · ${queue.length} phiếu chờ gửi` : `Đang gửi ${queue.length} phiếu…`}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Kiêng khem">
          <span className="meta mr-1">Kiêng khem</span>
          {tags.map((t) => (
            <button
              key={t.code}
              type="button"
              aria-pressed={shownTags.includes(t.code)}
              onClick={() => toggleTag(t.code)}
              className={`chip min-h-11 px-3.5 text-sm ${shownTags.includes(t.code) ? "border-danger! bg-danger-soft! text-danger!" : ""}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <Collapse open={reviewMeals.length > 0} gap={12}>
          <div className="flex items-center gap-3 rounded-[14px] bg-d-dtd-soft px-4 py-3 text-[#7A3A00]">
            <Icon name="refresh" />
            <div className="flex flex-1 flex-col">
              <b className="text-base">
                {a.meals.some((m, i) => m.needsReview && m.patient && !m.patient.onMenu && !slots[i].locked)
                  ? `Bếp đã bỏ ${a.meals.filter((m, i) => m.needsReview && m.patient && !m.patient.onMenu && !slots[i].locked).map((m) => m.patient!.name).join(", ")}`
                  : "Chế độ ăn vừa đổi"}
              </b>
              <span className="text-sm">
                Bữa {reviewMeals.map((m) => slots.find((s) => s.meal === m.meal)!.label.toLowerCase()).join(", ")} · hỏi lại người bệnh rồi lưu
              </span>
            </div>
          </div>
        </Collapse>

        {(hasToday || canByDiet) && (
          <div className="flex flex-wrap gap-2.5">
            {hasToday && (
              <button type="button" className="btn btn-ghost btn-wrap justify-start" onClick={copyToday}>
                <Icon name="list" />
                Sao chép đơn hôm nay
              </button>
            )}
            {canByDiet && (
              <button type="button" className="btn btn-ghost btn-wrap justify-start" onClick={byDiet}>
                <Icon name="file" />
                Điền món theo chế độ ăn
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-3 gap-1 rounded-[14px] bg-soft p-1" role="tablist">
          {slots.map((s) => {
            const picked = !!draft[s.meal].dishId;
            return (
              <button
                key={s.meal}
                type="button"
                role="tab"
                aria-selected={s.meal === meal}
                onClick={() => {
                  setMeal(s.meal);
                  setAddGuest(false);
                }}
                className={`flex min-h-14 items-center justify-center gap-1.5 rounded-xl text-[17px] font-semibold ${
                  s.meal === meal ? "bg-surface text-ink shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"
                }`}
              >
                {s.label}
                {s.locked ? <Icon name="lock" size={16} /> : picked ? <Icon name="check" size={18} /> : null}
              </button>
            );
          })}
        </div>

        {slot.locked ? (
          <p className="note text-[15px]">
            Bữa {slot.label.toLowerCase()} đã qua giờ chốt{server.patient ? `: ${server.patient.name}` : ", không đặt"}. Cần đổi thì báo điều dưỡng.
          </p>
        ) : !slot.dishes.length ? (
          <p className="note text-[15px]">Bếp chưa đăng thực đơn bữa này.</p>
        ) : (
          <>
            {removed && (
              <div className="flex min-h-16 items-center gap-3 rounded-[14px] border-[1.5px] border-dashed border-line bg-soft px-3 text-muted">
                <span className="flex-1 text-[17px] font-semibold line-through">{removed}</span>
                <span className="pill pill-lock">Đã bỏ</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              {tray.map((d) => dishCard(d, true))}
              {plain.map((d) => dishCard(d))}
            </div>
            {alternatives.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-[14px] border border-primary/30 bg-primary-soft/40 px-3 py-2.5">
                <span className="text-sm font-semibold">Món hợp kiêng khem:</span>
                {alternatives.map((d) => (
                  <button key={d.dishId} type="button" onClick={() => update(meal, (p) => ({ ...p, dishId: d.dishId }))} className="chip min-h-11 text-sm">
                    {d.name}
                  </button>
                ))}
              </div>
            )}
            {instead.length > 0 && (
              <section className="flex flex-col gap-2" aria-label="Món gọi thay mâm">
                <h3 className="text-base font-semibold">
                  Món gọi thay mâm <span className="meta font-normal">· không tính thêm</span>
                </h3>
                <div className="grid grid-cols-2 gap-2.5">{instead.map((d) => dishCard(d))}</div>
              </section>
            )}
          </>
        )}
        {/* Màn hẹp: suất khách nằm dưới danh sách món. */}
        {!slot.locked && slot.dishes.length > 0 && (
          <section className="card flex flex-col gap-1.5 p-3.5 lg:hidden">
            <GuestList slot={slot} guests={cur.guests} add={addGuest} setAdd={setAddGuest} onChange={(dishId, n) => update(meal, (p) => ({ ...p, guests: { ...p.guests, [dishId]: Math.max(0, Math.min(50, n)) } }))} />
          </section>
        )}
        {/* Màn hẹp: thanh lưu dính đáy kèm tóm tắt ba bữa. */}
        <div className="sticky bottom-0 z-10 -mx-5 mt-2 flex flex-col gap-2 border-t border-line bg-surface px-5 pt-3 pb-4 shadow-[0_-2px_8px_rgba(28,42,56,.06)] lg:hidden">
          <div className="grid grid-cols-3 gap-1.5">
            {slots.map((s, i) => {
              const { name, pill } = mealState(s, i);
              return (
                <button
                  key={s.meal}
                  type="button"
                  onClick={() => setMeal(s.meal)}
                  className={`flex min-h-12 min-w-0 flex-col items-start rounded-lg border px-2 py-1 text-left ${s.meal === meal ? "border-primary" : "border-line"}`}
                >
                  <span className="flex w-full items-center justify-between gap-1 text-xs text-muted">
                    {s.label}
                    {pill}
                  </span>
                  <span className="w-full truncate text-sm font-semibold">{draft[s.meal].dishId || s.locked ? (name ?? "Không đặt") : "Chưa chọn"}</span>
                </button>
              );
            })}
          </div>
          {missingText && (
            <p className="text-sm font-semibold text-danger" role="status">
              {missingText}
            </p>
          )}
          {errors}
          {askBox}
          {saveButton}
        </div>
      </main>

      <AnimatedCard
        as="aside"
        aria-label={`Phiếu phòng ${room.roomCode}`}
        className="card hidden flex-none p-3.5 lg:sticky lg:top-4 lg:flex lg:h-[calc(100dvh-64px-2rem)] lg:w-[300px]"
        innerClassName="flex h-full min-h-0 w-full min-w-0 flex-col gap-2.5"
      >
        <b className="num text-base">Phiếu {room.roomCode}</b>
        {slots.map((s, i) => {
          const { p, name, pill } = mealState(s, i);
          return (
            <button
              key={s.meal}
              type="button"
              onClick={() => setMeal(s.meal)}
              className={`flex min-h-[60px] w-full flex-none items-center justify-between gap-2 rounded-xl border-[1.5px] bg-surface px-3 py-2 text-left ${
                s.meal === meal ? "border-primary shadow-[inset_0_0_0_1.5px_var(--color-primary)]" : "border-line"
              }`}
            >
              <span className="flex min-w-0 flex-col">
                <span className="meta">{s.label}</span>
                <b className={`line-clamp-2 text-[15px] ${!p.dishId && a.meals[i].patient && !a.meals[i].patient!.onMenu ? "text-muted line-through" : ""}`}>
                  {p.dishId || s.locked ? (name ?? "Không đặt") : (a.meals[i].patient?.name ?? "Chưa chọn")}
                </b>
              </span>
              {pill}
            </button>
          );
        })}
        {!slot.locked && slot.dishes.length > 0 && (
          <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain border-t border-line pt-2">
            <GuestList slot={slot} guests={cur.guests} add={addGuest} setAdd={setAddGuest} onChange={(dishId, n) => update(meal, (p) => ({ ...p, guests: { ...p.guests, [dishId]: Math.max(0, Math.min(50, n)) } }))} />
            <Collapse open={guestCount > 10} gap={6}>
              <span className="text-sm font-semibold text-danger">Trên 10 suất, hỏi lại cho chắc</span>
            </Collapse>
          </div>
        )}
        <div className="mt-auto flex flex-none flex-col gap-2 pt-2">
          {errors}
          {missingText ? (
            <p className="text-sm font-semibold text-danger" role="status">
              {missingText}
            </p>
          ) : (
            <span className="meta">Đọc lại cho người nhà trước khi lưu</span>
          )}
          {askBox}
          {saveButton}
        </div>
      </AnimatedCard>
    </div>
  );
}

/** Suất khách của bữa: chỉ hiện món đã có số lượng, thêm món bằng nút "Thêm suất khách". */
function GuestList({
  slot,
  guests,
  add,
  setAdd,
  onChange,
}: {
  slot: Slot;
  guests: Record<number, number>;
  add: boolean;
  setAdd: (v: boolean) => void;
  onChange: (dishId: number, n: number) => void;
}) {
  const lines = slot.guestDishes.filter((d) => (guests[d.dishId] ?? 0) > 0);
  const rest = slot.guestDishes.filter((d) => !(guests[d.dishId] ?? 0));
  return (
    <>
      <b className="text-sm">
        Khách · {slot.label.toLowerCase()} <span className="meta num font-normal">{slot.guestPrice.toLocaleString("vi-VN")} đ/suất</span>
      </b>
      {lines.map((d) => {
        const q = guests[d.dishId] ?? 0;
        return (
          <div key={d.dishId} className="flex items-center justify-between gap-1.5">
            <span className="line-clamp-2 min-w-0 text-sm" title={d.name}>
              {d.name}
            </span>
            <span className="flex flex-none items-center rounded-xl border-[1.5px] border-line">
              <button type="button" onClick={() => onChange(d.dishId, q - 1)} aria-label={`Bớt suất khách ${d.name}`} className="size-11 text-xl">
                −
              </button>
              <span className="num w-7 text-center font-semibold">{q}</span>
              <button type="button" onClick={() => onChange(d.dishId, q + 1)} aria-label={`Thêm suất khách ${d.name}`} className="size-11 text-xl text-primary">
                +
              </button>
            </span>
          </div>
        );
      })}
      {!lines.length && !add && <span className="meta">Chưa có suất khách</span>}
      {rest.length > 0 &&
        (add ? (
          <div className="flex flex-col gap-1 rounded-xl bg-soft p-1.5">
            {rest.map((d) => (
              <button
                key={d.dishId}
                type="button"
                onClick={() => {
                  onChange(d.dishId, 1);
                  setAdd(false);
                }}
                className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-surface"
              >
                <span className="line-clamp-2">{d.name}</span>
                <span className="flex-none text-primary">+1</span>
              </button>
            ))}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdd(false)}>
              Đóng
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm justify-start" onClick={() => setAdd(true)}>
            + Thêm suất khách
          </button>
        ))}
    </>
  );
}
