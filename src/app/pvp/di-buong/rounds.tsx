"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Meal } from "@prisma/client";
import type { WardRoom } from "@/server/rounds";
import { Icon } from "@/app/_components/icons";
import { Collapse } from "@/app/_components/collapse";
import { AnimatedCard, AnimatedList } from "@/app/_components/motion";
import { DishPhoto } from "@/app/_components/dish-photo";
import { DietBadge, RestrictionPill, dietStyle } from "@/app/_components/diet";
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
type SlotDish = { dishId: number; name: string; kind: "MAM" | "MON"; components: string[]; standing: boolean; diets: string[]; photo: string | null };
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
  departments: { id: number; name: string }[];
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
  const [savedLocal, setSavedLocal] = useState<Record<number, true>>({});
  const firstTodo = rooms.find((r) => r.todo.missing || r.todo.review);
  const [sel, setSel] = useState<number | null>(props.initialRoom ?? firstTodo?.roomId ?? rooms[0]?.roomId ?? null);
  const firstOpen = slots.find((s) => !s.locked && s.dishes.length)?.meal ?? "SANG";
  const [meal, setMeal] = useState<Meal>((slots.find((s) => s.meal === props.initialMeal)?.meal as Meal) ?? firstOpen);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [result, setResult] = useState<{ roomId: number; failed: { meal: string; code: string; message: string }[] } | null>(null);
  const [pending, start] = useTransition();
  const tagLabel = useMemo(() => new Map(tags.map((t) => [t.code, t.label])), [tags]);

  const room = rooms.find((r) => r.roomId === sel) ?? null;
  const draft = room ? (drafts[room.roomId] ?? fromServer(room)) : null;
  const queuedRooms = new Set(queue.map((q) => q.roomCode));
  const isDone = (r: Room) => !!savedLocal[r.roomId] || queuedRooms.has(r.roomCode);
  const listed = rooms.filter((r) => filter === "all" || r.todo.missing || r.todo.review || savedLocal[r.roomId] || r.roomId === sel);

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
  const unfit = (d: Slot["dishes"][number]) => d.diets.length > 0 && !d.diets.includes(a.dietCode);
  const update = (m: Meal, f: (p: Pick) => Pick) => setDrafts((s) => ({ ...s, [room.roomId]: { ...draft, [m]: f(draft[m]) } }));
  const serverDraft = fromServer(room);

  // Bữa sẽ gửi: chưa chốt, đã chọn món, và khác bản trên máy chủ hoặc đang cần chọn lại hoặc chưa có phiếu.
  const toSave = slots
    .map((s, i) => ({ s, i, p: draft[s.meal], m: a.meals[i] }))
    .filter(({ s, p, m }) => !s.locked && p.dishId && (!m.orderId || m.needsReview || !same(p, serverDraft[s.meal])));
  const missingCount = slots.filter((s, i) => !s.locked && s.dishes.length && !draft[s.meal].dishId && !a.meals[i].orderId).length;

  const order = filter === "all" ? rooms : listed;
  const idx = order.findIndex((r) => r.roomId === room.roomId);
  const next = [...order.slice(idx + 1), ...order.slice(0, Math.max(idx, 0))].find((r) => !isDone(r) && (r.todo.missing || r.todo.review)) ?? null;

  const goto = (r: Room) => {
    setSel(r.roomId);
    setResult(null);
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
      setSavedLocal((s) => ({ ...s, [room.roomId]: true }));
      setDrafts((s) => {
        const n = { ...s };
        delete n[room.roomId];
        return n;
      });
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
  const removed = server.patient && !server.patient.onMenu ? server.patient.name : null;
  const reviewMeals = a.meals.filter((m, i) => m.needsReview && !slots[i].locked);
  const guestCount = Object.values(cur.guests).reduce((n, q) => n + q, 0);
  const failedHere = result?.roomId === room.roomId ? result.failed : [];
  const needsConfirm = failedHere.some((f) => f.code === "NEEDS_CONFIRMATION");

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-5 py-4 lg:flex-row">
      <nav aria-label="Phòng cần hỏi" className="flex flex-none flex-col gap-2 lg:max-h-[calc(100vh-96px)] lg:w-[270px] lg:overflow-y-auto">
        {props.departments.length > 1 && (
          <div className="flex flex-wrap gap-1.5">
            {props.departments.map((d) => (
              <Link key={d.id} href={`/pvp/di-buong?khoa=${d.id}&ngay=${props.date}`} className={`chip min-h-10 px-3.5 text-sm no-underline ${d.id === props.deptId ? "on" : ""}`}>
                {d.name}
              </Link>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-1 rounded-[14px] bg-soft p-1">
          {(["todo", "all"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`min-h-12 rounded-[11px] text-[15px] font-semibold ${filter === f ? "bg-surface text-ink shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"}`}
            >
              {f === "todo" ? `Cần hỏi ${rooms.filter((r) => (r.todo.missing || r.todo.review) && !isDone(r)).length}` : "Tất cả"}
            </button>
          ))}
        </div>
        <AnimatedList as="div" className="flex flex-col gap-2">
        {listed.map((r) => {
          const on = r.roomId === room.roomId;
          const done = isDone(r);
          const pill = done ? (
            <span className="pill bg-ok-soft text-ok">{queuedRooms.has(r.roomCode) ? "Chờ gửi" : "Đã lưu"}</span>
          ) : r.todo.review ? (
            <span className="pill pill-warn">Chọn lại</span>
          ) : r.todo.missing ? (
            <span className="pill pill-todo">Thiếu {r.todo.missing}</span>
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
                on ? `border-primary shadow-[inset_0_0_0_1.5px_var(--color-primary)]` : "border-line"
              } ${done && !on ? "bg-soft opacity-75" : ""}`}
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
          {a.restrictions.map((t) => (
            <RestrictionPill key={t} label={tagLabel.get(t) ?? t} />
          ))}
          <span className={`sync ml-auto ${online ? "" : "off"}`} role="status">
            {!online ? `Ngoại tuyến · ${queue.length} phiếu chờ gửi` : queue.length ? `Đang gửi ${queue.length} phiếu…` : "Đã đồng bộ"}
          </span>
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

        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" className="btn btn-ghost btn-wrap justify-start" disabled={!hasToday} onClick={copyToday}>
            <Icon name="list" />
            {props.isToday ? "Đang nhập cho hôm nay" : hasToday ? "Sao chép đơn hôm nay" : "Không có đơn hôm nay để chép"}
          </button>
          <button type="button" className="btn btn-ghost btn-wrap justify-start" onClick={byDiet}>
            <Icon name="file" />
            Theo chế độ {a.dietName}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-[14px] bg-soft p-1" role="tablist">
          {slots.map((s) => {
            const picked = !!draft[s.meal].dishId;
            return (
              <button
                key={s.meal}
                type="button"
                role="tab"
                aria-selected={s.meal === meal}
                onClick={() => setMeal(s.meal)}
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
              {slot.dishes.map((d) => {
                const on = cur.dishId === d.dishId;
                const bad = unfit(d);
                return (
                  <button
                    key={d.dishId}
                    type="button"
                    aria-pressed={on}
                    onClick={() => update(meal, (p) => ({ ...p, dishId: d.dishId }))}
                    className={`${d.kind === "MAM" ? "col-span-2" : ""} flex min-h-[88px] min-w-0 items-center gap-3 rounded-[14px] border-[1.5px] p-3 text-left transition-[border-color,box-shadow] duration-150 text-[17px] leading-tight font-semibold ${
                      bad
                        ? `border-danger bg-[#FFFBFA] ${on ? "shadow-[inset_0_0_0_2px_var(--color-danger)]" : "shadow-[inset_0_0_0_0.5px_var(--color-danger)]"}`
                        : on
                          ? `border-primary bg-surface shadow-[inset_0_0_0_1.5px_var(--color-primary)]`
                          : "border-line bg-surface"
                    }`}
                  >
                    <DishPhoto src={d.photo} alt={d.name} width={64} />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="line-clamp-2">{d.name}</span>
                      {d.kind === "MAM" && <span className="text-[15px] font-normal text-muted">{d.components.join(" · ")}</span>}
                      {d.standing && slot.choices.length > 0 && <span className="text-sm font-normal text-muted">Gọi thay mâm</span>}
                      {bad && (
                        <span className="flex items-center gap-1 text-sm font-medium text-danger">
                          <Icon name="warn" size={16} />
                          Không hợp {a.dietName}
                        </span>
                      )}
                    </span>
                    {on && (
                      <span className="flex size-7 flex-none items-center justify-center rounded-full bg-primary text-white">
                        <Icon name="check" size={18} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {slot.dishes.find((d) => d.dishId === cur.dishId)?.kind === "MAM" && slot.choices.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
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
            <div className="flex flex-wrap items-center gap-2">
              <span className="meta mr-1">Lưu ý cho bếp</span>
              {tags.map((t) => (
                <button
                  key={t.code}
                  type="button"
                  aria-pressed={cur.tags.includes(t.code)}
                  onClick={() => update(meal, (p) => ({ ...p, tags: p.tags.includes(t.code) ? p.tags.filter((x) => x !== t.code) : [...p.tags, t.code] }))}
                  className="chip min-h-11 px-3.5 text-sm"
                >
                  {t.label}
                </button>
              ))}
            </div>
          </>
        )}
      </main>

      <AnimatedCard as="aside" aria-label={`Phiếu phòng ${room.roomCode}`} className="card flex-none p-3.5 lg:w-[300px]" innerClassName="flex h-full flex-col gap-2.5">
        <b className="num text-base">Phiếu {room.roomCode}</b>
        {slots.map((s, i) => {
          const p = draft[s.meal];
          const name = s.dishes.find((d) => d.dishId === p.dishId)?.name ?? a.meals[i].patient?.name;
          const bad = s.dishes.find((d) => d.dishId === p.dishId && unfit(d));
          const st = s.locked
            ? <span className="pill pill-lock"><Icon name="lock" size={14} /></span>
            : !p.dishId
              ? <span className="pill pill-todo">{a.meals[i].needsReview ? "Chọn lại" : "Chưa"}</span>
              : bad
                ? <span className="pill pill-warn">Xem lại</span>
                : <span className="pill bg-ok-soft text-ok"><Icon name="check" size={14} /></span>;
          return (
            <button
              key={s.meal}
              type="button"
              onClick={() => setMeal(s.meal)}
              className={`flex min-h-[60px] w-full items-center justify-between gap-2 rounded-xl border-[1.5px] bg-surface px-3 py-2 text-left ${
                s.meal === meal ? `border-primary shadow-[inset_0_0_0_1.5px_var(--color-primary)]` : "border-line"
              }`}
            >
              <span className="flex min-w-0 flex-col">
                <span className="meta">{s.label}</span>
                <b className={`truncate text-[15px] ${!p.dishId && a.meals[i].patient && !a.meals[i].patient!.onMenu ? "text-muted line-through" : ""}`}>
                  {p.dishId || s.locked ? (name ?? "Không đặt") : (a.meals[i].patient?.name ?? "Chưa chọn")}
                </b>
              </span>
              {st}
            </button>
          );
        })}
        {!slot.locked && slot.dishes.length > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-line pt-2">
            <b className="text-sm">
              Khách · {slot.label.toLowerCase()} <span className="meta num font-normal">{slot.guestPrice.toLocaleString("vi-VN")} đ/suất</span>
            </b>
            {slot.guestDishes.map((d) => {
              const q = cur.guests[d.dishId] ?? 0;
              const set = (n: number) => update(meal, (p) => ({ ...p, guests: { ...p.guests, [d.dishId]: Math.max(0, Math.min(50, n)) } }));
              return (
                <div key={d.dishId} className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-sm" title={d.name}>
                    {d.name}
                  </span>
                  <span className="flex flex-none items-center rounded-xl border-[1.5px] border-line">
                    <button type="button" onClick={() => set(q - 1)} disabled={!q} aria-label={`Bớt suất khách ${d.name}`} className="size-11 text-xl disabled:text-line">
                      −
                    </button>
                    <span className="num w-7 text-center font-semibold">{q}</span>
                    <button type="button" onClick={() => set(q + 1)} aria-label={`Thêm suất khách ${d.name}`} className="size-11 text-xl text-primary">
                      +
                    </button>
                  </span>
                </div>
              );
            })}
            <Collapse open={guestCount > 10} gap={6}>
              <span className="text-sm font-semibold text-danger">Trên 10 suất, hỏi lại cho chắc</span>
            </Collapse>
          </div>
        )}
        <div className="mt-auto flex flex-col gap-2 pt-2">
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
          <span className="meta">{missingCount ? `Còn ${missingCount} bữa chưa chọn` : "Đọc lại cho người nhà trước khi lưu"}</span>
          <button type="button" className="btn btn-pri min-h-16 w-full text-lg" disabled={pending} onClick={() => save(needsConfirm)}>
            {pending ? "Đang lưu…" : needsConfirm ? "Xác nhận số suất khách, lưu" : next ? `Lưu, sang phòng ${next.roomCode}` : "Lưu, xong buổi đi buồng"}
          </button>
        </div>
      </AnimatedCard>
    </div>
  );
}
