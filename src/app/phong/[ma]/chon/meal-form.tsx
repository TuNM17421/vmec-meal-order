"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Meal } from "@prisma/client";
import type { PatientContext, PatientDish } from "@/server/patient";
import { Collapse } from "@/app/_components/collapse";
import { Icon } from "@/app/_components/icons";
import { DishPhoto } from "@/app/_components/dish-photo";
import { maybeConflicts, safeAlternatives, traitConflicts } from "@/server/traits";
import { saveMealAction, type Draft } from "../actions";
import { PatientHeader, vnd } from "../ui";

type Dish = PatientDish & { photo: string | null };
const GUEST_CONFIRM_THRESHOLD = 10;

/**
 * BN03: một màn cho suất bệnh nhân, lưu ý cho bếp và suất khách.
 * BN03b: trên 10 suất khách thì hiện tấm xác nhận ở đáy.
 * BN05: người khác vừa sửa phiếu thì hiện chỗ khác nhau để chọn giữ bản nào.
 */
export function MealForm(props: {
  qrToken: string;
  date: string;
  meal: Meal;
  header: { title: string; back: string };
  patient: PatientContext;
  cutoff: string;
  dietName: string;
  dishes: Dish[];
  /** Món đặt được cho suất khách (thực đơn Chung) và giá một suất của bữa. */
  guestDishes: Dish[];
  guestPrice: number;
  /** Lựa chọn trong mâm, chỉ có ở bữa trưa, tối. */
  trayChoices: { code: string; label: string; instead: string }[];
  tags: { code: string; label: string }[];
  needsReview: boolean;
  initial: Draft;
}) {
  const { dishes, guestDishes, guestPrice, tags } = props;
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(props.initial);
  const [error, setError] = useState<string | null>(null);
  const [confirmTotal, setConfirmTotal] = useState<number | null>(null);
  const [conflict, setConflict] = useState<{ latest: Draft; mine: Draft; who: string; at: string } | null>(null);
  const [pending, start] = useTransition();
  const sheet = useRef<HTMLDialogElement>(null);

  const guestLines = guestDishes.map((d) => ({ dish: d, qty: draft.guests[d.dishId] ?? 0 })).filter((g) => g.qty > 0);
  const guestCount = guestLines.reduce((s, g) => s + g.qty, 0);
  const guestTotal = guestCount * guestPrice;
  // Cả bữa không món nào có ảnh thì ẩn cột ảnh.
  const anyPhoto = dishes.some((d) => d.photo);
  const tray = dishes.find((d) => d.kind === "MAM");
  // Trưa, tối: món thường trực là món gọi thay mâm, gom vào một mục thu gọn.
  const instead = tray ? dishes.filter((d) => d.kind !== "MAM") : [];
  const listed = tray ? [tray] : dishes;
  const pickedInstead = instead.some((d) => d.dishId === props.initial.patientDishId);
  // Chip đang bật lúc mở màn lên trước; giữ thứ tự cố định trong lúc bấm để chip không nhảy chỗ.
  const [tagOrder] = useState(() => [...tags].sort((a, b) => Number(props.initial.tags.includes(b.code)) - Number(props.initial.tags.includes(a.code))));
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);
  const mealLower = props.header.title.split(" · ")[0].toLowerCase();

  const save = (d: Draft, confirm = false) => {
    setError(null);
    start(async () => {
      const r = await saveMealAction(props.qrToken, {
        date: props.date,
        meal: props.meal,
        version: d.version,
        patientDishId: d.patientDishId,
        tags: d.tags,
        choices: tray && d.patientDishId === tray.dishId ? d.choices : [],
        note: d.note,
        guests: Object.entries(d.guests).map(([dishId, quantity]) => ({ dishId: Number(dishId), quantity })),
        confirm,
      });
      if (r.kind === "saved") {
        sheet.current?.close();
        router.push(r.href);
      } else if (r.kind === "confirm") {
        setConfirmTotal(r.guestTotal);
        sheet.current?.showModal();
      } else if (r.kind === "conflict") {
        sheet.current?.close();
        setConflict({ latest: r.latest, mine: d, who: r.who, at: r.at });
        // Bắt đầu từ bản của mình, chỉ đổi số phiên bản để lần lưu tới khớp bản mới nhất.
        setDraft({ ...d, version: r.latest.version });
      } else {
        setError(r.message);
      }
    });
  };

  const setGuest = (dishId: number, delta: number) =>
    setDraft((s) => ({ ...s, guests: { ...s.guests, [dishId]: Math.max(0, Math.min(50, (s.guests[dishId] ?? 0) + delta)) } }));
  const toggleChoice = (code: string) =>
    setDraft((s) => ({ ...s, choices: s.choices.includes(code) ? s.choices.filter((t) => t !== code) : [...s.choices, code] }));
  const toggleTag = (code: string) =>
    setDraft((s) => ({ ...s, tags: s.tags.includes(code) ? s.tags.filter((t) => t !== code) : [...s.tags, code] }));

  // Giữ chữ lỗi cũ trong lúc khối đang thu lại, để không bị trống rồi mới đóng.
  const [lastError, setLastError] = useState(error);
  if (error && error !== lastError) setLastError(error);
  const errorBox = (
    <Collapse open={!!error} gap={10}>
      <p role="alert" className="alert-danger text-[15px]">
        <Icon name="warn" />
        {error ?? lastError}
      </p>
    </Collapse>
  );

  const confirmSheet = (
    <dialog
      ref={sheet}
      aria-label="Xác nhận số suất khách"
      className="mx-auto mt-auto mb-0 w-full max-w-[480px] rounded-t-[20px] bg-surface p-5 pb-6 text-ink backdrop:bg-[rgba(28,42,56,.45)]"
    >
      <div className="flex flex-col gap-3.5">
        <span aria-hidden className="h-[5px] w-11 self-center rounded bg-line" />
        <div className="flex items-center gap-3">
          <span className="text-d-dtd">
            <Icon name="warn" size={28} />
          </span>
          <h2 className="text-xl font-semibold">Đặt {confirmTotal ?? guestCount} suất khách?</h2>
        </div>
        <div className="card px-4 py-1">
          {guestLines.map((g) => (
            <div key={g.dish.dishId} className="flex items-center justify-between gap-3 border-b border-line py-3">
              <span className="truncate text-base">{g.dish.name}</span>
              <b className="num text-base">× {g.qty}</b>
            </div>
          ))}
          <div className="flex items-center justify-between py-3">
            <span className="text-sm text-muted">Cộng viện phí</span>
            <b className="num text-lg">{vnd(guestTotal)}</b>
          </div>
        </div>
        <button type="button" className="btn btn-pri min-h-14 w-full" disabled={pending} onClick={() => save(draft, true)}>
          {pending ? "Đang lưu…" : `Đúng, đặt ${guestCount} suất`}
        </button>
        <button type="button" className="btn btn-ghost w-full" onClick={() => sheet.current?.close()}>
          Sửa số lượng
        </button>
      </div>
    </dialog>
  );

  const footer = (label: string, onClick: () => void) => (
    <footer className="sticky bottom-0 flex flex-none flex-col gap-2 bg-surface px-5 py-4 shadow-[0_-2px_8px_rgba(28,42,56,.06)]">
      <div className="flex items-baseline justify-between">
        <span className="text-sm text-muted">1 suất bệnh nhân{guestCount ? ` + ${guestCount} suất khách` : ""}</span>
        <span className="num text-base">
          <span className="text-sm text-muted">Suất khách: </span>
          <b className="text-lg font-semibold">{vnd(guestTotal)}</b>
        </span>
      </div>
      <button type="button" className="btn btn-pri min-h-[60px] w-full" disabled={pending} onClick={onClick}>
        {pending ? "Đang lưu…" : label}
      </button>
    </footer>
  );

  if (conflict) {
    const { latest, mine } = conflict;
    const name = (id: number) => dishes.find((d) => d.dishId === id)?.name ?? "Món khác";
    const ids = [...new Set([...Object.keys(latest.guests), ...Object.keys(mine.guests)].map(Number))].filter((id) => guestDishes.some((d) => d.dishId === id));
    const diffs = (latest.patientDishId !== mine.patientDishId ? 1 : 0) + ids.filter((id) => (latest.guests[id] ?? 0) !== (mine.guests[id] ?? 0)).length;
    const theirs = conflict.who === "Phục vụ phòng" ? "Bản của PVP" : `Bản của ${conflict.who.toLowerCase()}`;
    const choice = (a: { label: string; value: string; on: boolean; pick: () => void }, b: { label: string; value: string; on: boolean; pick: () => void }) => (
      <div className="grid grid-cols-2 gap-2">
        {[a, b].map((x) => (
          <button
            key={x.label}
            type="button"
            aria-pressed={x.on}
            onClick={x.pick}
            className={`flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-sm font-medium ${
              x.on ? "border-[3px] border-primary bg-soft" : "border-[1.5px] border-line bg-surface"
            }`}
          >
            {x.label}
            <b className="num text-center text-lg leading-tight">{x.value}</b>
          </button>
        ))}
      </div>
    );
    return (
      <>
        <PatientHeader title={props.header.title} patient={props.patient} back={props.header.back} />
        <main className="flex flex-1 flex-col gap-4 px-5 py-4">
          <p className="note flex items-start gap-2.5">
            <Icon name="refresh" />
            <span>
              <b>{conflict.who} vừa sửa phiếu</b> {conflict.at && <span className="meta num">{conflict.at}</span>}
              <br />
              {diffs ? `${diffs} chỗ khác, chọn bản giữ lại bên dưới` : "Giống bản của bạn, lưu lại là xong"}
            </span>
          </p>
          {errorBox}
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">Suất bệnh nhân</h2>
            {latest.patientDishId === mine.patientDishId ? (
              <Same text={name(mine.patientDishId)} />
            ) : (
              choice(
                { label: theirs, value: name(latest.patientDishId), on: draft.patientDishId === latest.patientDishId, pick: () => setDraft((s) => ({ ...s, patientDishId: latest.patientDishId })) },
                { label: "Bạn vừa chọn", value: name(mine.patientDishId), on: draft.patientDishId === mine.patientDishId, pick: () => setDraft((s) => ({ ...s, patientDishId: mine.patientDishId })) },
              )
            )}
          </section>
          {ids.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-lg font-semibold">Suất khách</h2>
              {ids.map((id) => {
                const a = latest.guests[id] ?? 0;
                const b = mine.guests[id] ?? 0;
                const d = guestDishes.find((x) => x.dishId === id)!;
                if (a === b) return <Same key={id} text={`${d.name} × ${a}`} />;
                const set = (q: number) => () => setDraft((s) => ({ ...s, guests: { ...s.guests, [id]: q } }));
                const cur = draft.guests[id] ?? 0;
                return (
                  <div key={id} className="flex flex-col gap-2.5 rounded-[14px] border-2 border-ink bg-surface p-3">
                    <div className="flex items-baseline justify-between">
                      <span className="text-base font-semibold">{d.name}</span>
                      <span className="meta num">{vnd(guestPrice)}</span>
                    </div>
                    {choice(
                      { label: theirs, value: String(a), on: cur === a, pick: set(a) },
                      { label: "Bạn vừa chọn", value: String(b), on: cur === b, pick: set(b) },
                    )}
                  </div>
                );
              })}
            </section>
          )}
        </main>
        {footer(guestCount ? `Lưu với ${guestCount} suất khách` : "Lưu phiếu", () => save(draft))}
        {confirmSheet}
      </>
    );
  }

  // Suất khách bữa trưa, tối: mâm cơm trước, món gọi thay mâm thu gọn.
  const guestTray = guestDishes.some((d) => d.kind === "MAM");
  const guestMain = guestTray ? guestDishes.filter((d) => d.kind === "MAM") : guestDishes;
  const guestInstead = guestTray ? guestDishes.filter((d) => d.kind !== "MAM") : [];
  const guestRow = (d: Dish) => {
    const q = draft.guests[d.dishId] ?? 0;
    return (
      <div key={d.dishId} className="flex items-center justify-between gap-2 py-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="line-clamp-2 text-base">{d.name}</span>
          {d.kind === "MAM" && <span className="meta line-clamp-2">{d.components.join(", ")}</span>}
        </div>
        <div className="flex flex-none items-center rounded-xl border-[1.5px] border-line">
          <button type="button" onClick={() => setGuest(d.dishId, -1)} disabled={!q} aria-label={`Bớt một suất ${d.name}`} className="size-12 text-2xl text-ink disabled:text-line">
            −
          </button>
          <span className="num w-8 text-center text-lg font-semibold" aria-live="polite">
            {q}
          </span>
          <button type="button" onClick={() => setGuest(d.dishId, 1)} aria-label={`Thêm một suất ${d.name}`} className="size-12 text-2xl text-primary">
            +
          </button>
        </div>
      </div>
    );
  };

  const radio = (d: Dish) => {
    const on = draft.patientDishId === d.dishId;
    // Món trùng mục kiêng đang bật: vẫn chọn được, chỉ báo rõ lý do.
    const reasons = d.unfit ? [] : traitConflicts(d, draft.tags);
    const soft = d.unfit ? [] : maybeConflicts(d, draft.tags);
    return (
      <button
        key={d.dishId}
        type="button"
        role="radio"
        aria-checked={on}
        aria-disabled={d.unfit}
        onClick={() => {
          if (d.unfit) return;
          setDraft((s) => ({ ...s, patientDishId: d.dishId }));
          setError(null);
        }}
        className={`flex items-center gap-3 rounded-[14px] border-[1.5px] bg-surface px-4 py-2.5 text-left text-base font-medium transition-[border-color,box-shadow] duration-150 ${
          reasons.length
            ? `border-danger bg-[#FFFBFA] ${on ? "shadow-[inset_0_0_0_2px_var(--color-danger)]" : ""}`
            : on
              ? "border-primary shadow-[inset_0_0_0_1.5px_var(--color-primary)]"
              : "border-line"
        } ${d.unfit ? "cursor-not-allowed" : ""}`}
      >
        <span
          aria-hidden
          className={`size-[22px] flex-none rounded-full ${on ? `border-[7px] ${reasons.length ? "border-danger" : "border-primary"}` : d.unfit ? "border-2 border-danger" : "border-2 border-muted"}`}
        />
        {anyPhoto && <DishPhoto src={d.photo} alt={d.name} width={64} plain />}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={`line-clamp-2 ${d.unfit ? "text-muted" : ""}`}>{d.name}</span>
          {d.kind === "MAM" && (
            <span className="flex flex-col text-[15px] font-normal text-muted">
              {d.components.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </span>
          )}
          {d.standing && !tray && <span className="text-sm font-normal text-muted">Món luôn có</span>}
          {d.unfit && (
            <span className="flex items-center gap-1 text-sm font-semibold text-danger">
              <Icon name="warn" size={16} />
              Không hợp {props.dietName}
            </span>
          )}
          {reasons.length > 0 && (
            <span className="flex items-center gap-1 text-sm font-semibold text-danger">
              <Icon name="warn" size={16} />
              {reasons.join(" · ")}
            </span>
          )}
          {soft.length > 0 && (
            <span className="flex items-start gap-1 text-sm font-semibold text-d-dtd">
              <Icon name="warn" size={16} className="mt-0.5 flex-none" />
              <span>
                {soft.join(" · ")} <span className="font-normal">(AI gợi ý)</span>
              </span>
            </span>
          )}
        </span>
      </button>
    );
  };

  // Món đang chọn trùng kiêng (chắc hoặc có thể): gợi ý món thay hợp kiêng khem và chế độ ăn, lọc theo thẻ bếp đã gắn.
  const picked = dishes.find((d) => d.dishId === draft.patientDishId);
  const clashes = picked && !picked.unfit && (traitConflicts(picked, draft.tags).length > 0 || maybeConflicts(picked, draft.tags).length > 0);
  const alternatives = clashes ? safeAlternatives(dishes.filter((d) => !d.unfit), draft.tags, { except: picked.dishId }) : [];

  return (
    <>
      <PatientHeader title={props.header.title} patient={props.patient} back={props.header.back} />
      <main className="flex flex-1 flex-col gap-[22px] px-5 py-4">
        {props.needsReview && (
          <p className="note border border-d-dtd/40 bg-d-dtd-soft text-[15px]">
            Bếp vừa đổi thực đơn hoặc chế độ ăn vừa đổi. Chọn lại món cho người bệnh giúp bếp nhé.
          </p>
        )}
        <section className="flex flex-col gap-2.5" aria-labelledby="bn-h">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
            <h2 id="bn-h" className="text-lg font-semibold">Suất bệnh nhân</h2>
            <span className="num flex items-center gap-1.5 text-sm whitespace-nowrap text-muted">
              <Icon name="clock" size={18} />
              Sửa đến {props.cutoff}
            </span>
          </div>
          <div ref={errorRef} className="scroll-mt-20">
            {errorBox}
          </div>
          <div role="radiogroup" aria-labelledby="bn-h" className="flex flex-col gap-2.5">
            {listed.map((d) => radio(d))}
            {tray && draft.patientDishId === tray.dishId && props.trayChoices.length > 0 && (
              <div className="flex flex-col gap-2 rounded-[14px] bg-soft px-4 py-3">
                <span className="text-sm text-muted">Đổi trong mâm (không chọn thì bếp làm như thường)</span>
                <div className="flex flex-wrap gap-2">
                  {props.trayChoices.map((c) => (
                    <button key={c.code} type="button" aria-pressed={draft.choices.includes(c.code)} onClick={() => toggleChoice(c.code)} className="chip">
                      {c.label} thay {c.instead.toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {alternatives.length > 0 && (
              <div className="flex flex-col gap-2 rounded-[14px] border border-primary/30 bg-primary-soft/40 px-4 py-3">
                <span className="text-sm font-semibold">Món hợp kiêng khem có thể chọn thay</span>
                <div className="flex flex-wrap gap-2">
                  {alternatives.map((d) => (
                    <button key={d.dishId} type="button" onClick={() => setDraft((s) => ({ ...s, patientDishId: d.dishId }))} className="chip">
                      {d.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {instead.length > 0 && (
              <details className="more" open={pickedInstead}>
                <summary>Gọi món khác thay mâm ({instead.length})</summary>
                <div className="body flex flex-col gap-2.5">{instead.map((d) => radio(d))}</div>
              </details>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-2.5">
          <h3 className="text-base font-semibold">Lưu ý cho bếp</h3>
          <div className="flex flex-wrap gap-2">
            {tagOrder.map((t) => (
              <button key={t.code} type="button" aria-pressed={draft.tags.includes(t.code)} onClick={() => toggleTag(t.code)} className="chip">
                {t.label}
              </button>
            ))}
          </div>
          <details className="more" open={!!props.initial.note}>
            <summary>Thêm ghi chú</summary>
            <div className="body">
              <textarea
                rows={2}
                maxLength={140}
                aria-label="Ghi chú cho bếp"
                placeholder="Ví dụ: cắt nhỏ thịt, ít cơm"
                value={draft.note}
                onChange={(e) => setDraft((s) => ({ ...s, note: e.target.value }))}
                className="inp min-h-0 py-3 text-base"
              />
            </div>
          </details>
        </section>

        <section className="card flex flex-col gap-2.5 p-4" aria-labelledby="khach-h">
          <div className="flex items-baseline justify-between">
            <h2 id="khach-h" className="text-lg font-semibold">Suất khách</h2>
            <span className="pill pill-lock">Có phí</span>
          </div>
          <span className="meta num">{vnd(guestPrice)} một suất, chọn món nào cũng vậy</span>
          {guestMain.map(guestRow)}
          {guestInstead.length > 0 && (
            <details className="more" open={guestInstead.some((d) => (props.initial.guests[d.dishId] ?? 0) > 0)}>
              <summary>Món gọi thay mâm ({guestInstead.length})</summary>
              <div className="body flex flex-col">{guestInstead.map(guestRow)}</div>
            </details>
          )}
          <Collapse open={guestCount > GUEST_CONFIRM_THRESHOLD} gap={10}>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-danger">
              <Icon name="warn" size={18} />
              Trên 10 suất, kiểm tra lại
            </p>
          </Collapse>
        </section>
      </main>
      {footer(`Lưu phiếu ${mealLower}`, () => {
        if (!draft.patientDishId) return setError("Chưa chọn món cho người bệnh");
        save(draft);
      })}
      {confirmSheet}
    </>
  );
}

function Same({ text }: { text: string }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border-[1.5px] border-line bg-surface px-4 py-3">
      <span className="text-base">{text}</span>
      <span className="flex items-center gap-1 text-sm text-ok">
        <Icon name="check" size={18} />
        Giống nhau
      </span>
    </div>
  );
}
