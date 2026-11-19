"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Meal } from "@prisma/client";
import type { PatientContext, PatientDish } from "@/server/patient";
import { Collapse } from "@/app/[lang]/_components/collapse";
import { Icon } from "@/app/[lang]/_components/icons";
import { DishPhoto } from "@/app/[lang]/_components/dish-photo";
import { maybeConflicts, safeAlternatives, traitConflicts } from "@/server/traits";
import { saveMealAction, type Draft } from "../actions";
import { SignSheet, type Signer } from "./sign-sheet";
import { PatientHeader, useVnd } from "../ui";
import { useExtracted, useLocale } from "next-intl";
import { tr } from "@/i18n/server-text";
import { markLiveSaved } from "@/app/[lang]/_components/live-refresh";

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
  /** Lựa chọn trong suất cơm, chỉ có ở bữa trưa, tối. */
  trayChoices: { code: string; label: string; instead: string }[];
  /** Mục kiêng người nhà tự chọn được (y tế, tôn giáo). */
  tags: { code: string; label: string }[];
  /** Kiêng khem điều dưỡng đã ghi khi nhận bệnh: chỉ xem, vẫn dùng để báo món trùng mục kiêng. */
  nurseTags: { code: string; label: string }[];
  needsReview: boolean;
  initial: Draft;
}) {
  const t = useExtracted();
  const locale = useLocale();
  const vnd = useVnd();
  const { dishes, guestDishes, guestPrice, tags } = props;
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(props.initial);
  const [error, setError] = useState<string | null>(null);
  const [confirmTotal, setConfirmTotal] = useState<number | null>(null);
  const [conflict, setConflict] = useState<{ latest: Draft; mine: Draft; who: string; at: string; pvp: boolean } | null>(null);
  const [pending, start] = useTransition();
  const sheet = useRef<HTMLDialogElement>(null);

  const guestLines = guestDishes.map((d) => ({ dish: d, qty: draft.guests[d.dishId] ?? 0 })).filter((g) => g.qty > 0);
  const guestCount = guestLines.reduce((s, g) => s + g.qty, 0);
  const guestTotal = guestCount * guestPrice;
  // Cả bữa không món nào có ảnh thì ẩn cột ảnh.
  const anyPhoto = dishes.some((d) => d.photo);
  const tray = dishes.find((d) => d.kind === "MAM");
  // Trưa, tối: món thường trực là món gọi thay suất cơm, gom vào một mục thu gọn.
  const instead = tray ? dishes.filter((d) => d.kind !== "MAM") : [];
  const listed = tray ? [tray] : dishes;
  const pickedInstead = instead.some((d) => d.dishId === props.initial.patientDishId);
  // Chip người nhà chọn được, trừ mục điều dưỡng đã ghi (đã hiện ở trên).
  const nurseCodes = props.nurseTags.map((x) => x.code);
  const familyTags = tags.filter((x) => !nurseCodes.includes(x.code));
  const familyOn = (d: Draft) => familyTags.filter((x) => d.tags.includes(x.code));
  // Lưu ý cho bếp thu gọn sẵn; chỉ mở sẵn khi phiếu đã có lưu ý của người nhà.
  const [noteOpen, setNoteOpen] = useState(() => !!props.initial.note.trim() || familyOn(props.initial).length > 0);
  // Mục kiêng tính món trùng: của điều dưỡng cộng mục người nhà vừa chọn.
  const activeTags = [...new Set([...nurseCodes, ...draft.tags])];
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);
  const mealLower = props.header.title.split(" · ")[0].toLowerCase();

  // BN-03c: thêm hoặc đổi suất khách thì ký xác nhận trước khi đặt (không đổi suất khách thì không ký lại).
  const [signOpen, setSignOpen] = useState(false);
  const guestKey = (g: Record<number, number>) => Object.entries(g).filter(([, q]) => q > 0).map(([id, q]) => `${id}:${q}`).sort().join();
  const needsSign = (d: Draft) => guestKey(d.guests) !== "" && guestKey(d.guests) !== guestKey(props.initial.guests);
  const submit = (d: Draft) => (needsSign(d) ? (setError(null), setSignOpen(true)) : save(d));

  const save = (d: Draft, confirm = false, signature?: { signer: Signer; path: string }) => {
    setError(null);
    // Dị ứng phải ghi rõ dị ứng gì, bếp mới tránh được.
    if (d.tags.includes("DI_UNG") && !nurseCodes.includes("DI_UNG") && !d.note.trim()) {
      setNoteOpen(true);
      setError(t("Ghi rõ dị ứng gì trong ô ghi chú để bếp tránh"));
      return;
    }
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
        signature: signature ?? null,
      });
      if (r.kind === "sign") {
        setSignOpen(true);
      } else if (r.kind === "saved") {
        markLiveSaved();
        setSignOpen(false);
        sheet.current?.close();
        router.push(r.href);
      } else if (r.kind === "confirm") {
        setConfirmTotal(r.guestTotal);
        sheet.current?.showModal();
      } else if (r.kind === "conflict") {
        sheet.current?.close();
        setSignOpen(false);
        setConflict({ latest: r.latest, mine: d, who: r.who, at: r.at, pvp: r.pvp });
        // Bắt đầu từ bản của mình, chỉ đổi số phiên bản để lần lưu tới khớp bản mới nhất.
        setDraft({ ...d, version: r.latest.version });
      } else {
        setSignOpen(false);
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
      aria-label={t("Xác nhận số suất khách")}
      className="mx-auto mt-auto mb-0 w-full max-w-[480px] rounded-t-[20px] bg-surface p-5 pb-6 text-ink backdrop:bg-[rgba(28,42,56,.45)]"
    >
      <div className="flex flex-col gap-3.5">
        <span aria-hidden className="h-[5px] w-11 self-center rounded bg-line" />
        <div className="flex items-center gap-3">
          <span className="text-d-dtd">
            <Icon name="warn" size={28} />
          </span>
          <h2 className="text-xl font-semibold">{t("Đặt {n, plural, other {# suất khách}}?", { n: confirmTotal ?? guestCount })}</h2>
        </div>
        <div className="card px-4 py-1">
          {guestLines.map((g) => (
            <div key={g.dish.dishId} className="flex items-center justify-between gap-3 border-b border-line py-3">
              <span className="truncate text-base">{g.dish.name}</span>
              <b className="num text-base">× {g.qty}</b>
            </div>
          ))}
          <div className="flex items-center justify-between py-3">
            <span className="text-sm text-muted">{t("Cộng viện phí")}</span>
            <b className="num text-lg">{vnd(guestTotal)}</b>
          </div>
        </div>
        <button type="button" className="btn btn-pri min-h-14 w-full" disabled={pending} onClick={() => save(draft, true)}>
          {pending ? t("Đang lưu…") : t("Đúng, đặt {n, plural, other {# suất}}", { n: guestCount })}
        </button>
        <button type="button" className="btn btn-ghost w-full" onClick={() => sheet.current?.close()}>
          {t("Sửa số lượng")}
        </button>
      </div>
    </dialog>
  );

  const picked = dishes.find((d) => d.dishId === draft.patientDishId);
  const signSheet = (
    <SignSheet
      open={signOpen}
      title={t("Xác nhận đặt {meal}", { meal: mealLower })}
      patientLine={picked ? tr(locale, picked.name) : null}
      guests={guestLines.map((g) => ({ name: tr(locale, g.dish.name), qty: g.qty }))}
      total={vnd(guestTotal)}
      cutoff={props.cutoff}
      many={guestCount > GUEST_CONFIRM_THRESHOLD}
      pending={pending}
      onClose={() => setSignOpen(false)}
      onSign={(signer, path) => save(draft, guestCount > GUEST_CONFIRM_THRESHOLD, { signer, path })}
    />
  );

  const footer = (label: string, onClick: () => void) => (
    <footer className="sticky bottom-0 flex flex-none flex-col gap-2 bg-surface px-5 py-4 shadow-[0_-2px_8px_rgba(28,42,56,.06)]">
      <div className="flex items-baseline justify-between">
        <span className="text-sm text-muted">{guestCount ? t("1 suất bệnh nhân + {n, plural, other {# suất khách}}", { n: guestCount }) : t("1 suất bệnh nhân")}</span>
        <span className="num text-base">
          <span className="text-sm text-muted">{t("Suất khách")}: </span>
          <b className="text-lg font-semibold">{vnd(guestTotal)}</b>
        </span>
      </div>
      <button type="button" className="btn btn-pri min-h-[60px] w-full" disabled={pending} onClick={onClick}>
        {pending ? t("Đang lưu…") : label}
      </button>
    </footer>
  );

  if (conflict) {
    const { latest, mine } = conflict;
    const name = (id: number) => dishes.find((d) => d.dishId === id)?.name ?? t("Món khác");
    const ids = [...new Set([...Object.keys(latest.guests), ...Object.keys(mine.guests)].map(Number))].filter((id) => guestDishes.some((d) => d.dishId === id));
    const diffs = (latest.patientDishId !== mine.patientDishId ? 1 : 0) + ids.filter((id) => (latest.guests[id] ?? 0) !== (mine.guests[id] ?? 0)).length;
    const theirs = conflict.pvp ? t("Bản của PVP") : t("Bản của {who}", { who: locale === "en" ? conflict.who : conflict.who.toLowerCase() });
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
              <b>{t("{who} vừa sửa phiếu", { who: conflict.who })}</b> {conflict.at && <span className="meta num">{conflict.at}</span>}
              <br />
              {diffs ? t("{n, plural, other {# chỗ khác}}, chọn bản giữ lại bên dưới", { n: diffs }) : t("Giống bản của bạn, lưu lại là xong")}
            </span>
          </p>
          {errorBox}
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">{t("Suất bệnh nhân")}</h2>
            {latest.patientDishId === mine.patientDishId ? (
              <Same text={name(mine.patientDishId)} />
            ) : (
              choice(
                { label: theirs, value: name(latest.patientDishId), on: draft.patientDishId === latest.patientDishId, pick: () => setDraft((s) => ({ ...s, patientDishId: latest.patientDishId })) },
                { label: t("Bạn vừa chọn"), value: name(mine.patientDishId), on: draft.patientDishId === mine.patientDishId, pick: () => setDraft((s) => ({ ...s, patientDishId: mine.patientDishId })) },
              )
            )}
          </section>
          {ids.length > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-lg font-semibold">{t("Suất khách")}</h2>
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
                      { label: t("Bạn vừa chọn"), value: String(b), on: cur === b, pick: set(b) },
                    )}
                  </div>
                );
              })}
            </section>
          )}
        </main>
        {footer(guestCount ? t("Lưu với {n, plural, other {# suất khách}}", { n: guestCount }) : t("Lưu phiếu"), () => submit(draft))}
        {confirmSheet}
        {signSheet}
      </>
    );
  }

  // Suất khách bữa trưa, tối: suất cơm trước, món gọi thay suất cơm thu gọn.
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
          <button type="button" onClick={() => setGuest(d.dishId, -1)} disabled={!q} aria-label={t("Bớt một suất {dish}", { dish: d.name })} className="size-12 text-2xl text-ink disabled:text-line">
            −
          </button>
          <span className="num w-8 text-center text-lg font-semibold" aria-live="polite">
            {q}
          </span>
          <button type="button" onClick={() => setGuest(d.dishId, 1)} aria-label={t("Thêm một suất {dish}", { dish: d.name })} className="size-12 text-2xl text-primary">
            +
          </button>
        </div>
      </div>
    );
  };

  const radio = (d: Dish) => {
    const on = draft.patientDishId === d.dishId;
    // Món trùng mục kiêng đang bật: vẫn chọn được, chỉ báo rõ lý do.
    const reasons = d.unfit ? [] : traitConflicts(d, activeTags);
    const soft = d.unfit ? [] : maybeConflicts(d, activeTags);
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
          {d.standing && !tray && <span className="text-sm font-normal text-muted">{t("Món luôn có")}</span>}
          {d.unfit && (
            <span className="flex items-center gap-1 text-sm font-semibold text-danger">
              <Icon name="warn" size={16} />
              {t("Không hợp {diet}", { diet: props.dietName })}
            </span>
          )}
          {reasons.length > 0 && (
            <span className="flex items-center gap-1 text-sm font-semibold text-danger">
              <Icon name="warn" size={16} />
              {reasons.map((r) => tr(locale, r)).join(" · ")}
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
  const clashes = picked && !picked.unfit && (traitConflicts(picked, activeTags).length > 0 || maybeConflicts(picked, activeTags).length > 0);
  const alternatives = clashes ? safeAlternatives(dishes.filter((d) => !d.unfit), activeTags, { except: picked.dishId }) : [];

  return (
    <>
      <PatientHeader title={props.header.title} patient={props.patient} back={props.header.back} />
      <main className="flex flex-1 flex-col gap-[22px] px-5 py-4">
        {props.needsReview && (
          <p className="note border border-d-dtd/40 bg-d-dtd-soft text-[15px]">
            {t("Bếp vừa đổi thực đơn hoặc chế độ ăn vừa đổi. Chọn lại món cho người bệnh giúp bếp nhé.")}
          </p>
        )}
        <section className="flex flex-col gap-2.5" aria-labelledby="bn-h">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
            <h2 id="bn-h" className="text-lg font-semibold">{t("Suất bệnh nhân")}</h2>
            <span className="num flex items-center gap-1.5 text-sm whitespace-nowrap text-muted">
              <Icon name="clock" size={18} />
              {t("Sửa đến {at}", { at: props.cutoff })}
            </span>
          </div>
          <div ref={errorRef} className="scroll-mt-20">
            {errorBox}
          </div>
          <div role="radiogroup" aria-labelledby="bn-h" className="flex flex-col gap-2.5">
            {listed.map((d) => radio(d))}
            {tray && draft.patientDishId === tray.dishId && props.trayChoices.length > 0 && (
              <div className="flex flex-col gap-2 rounded-[14px] bg-soft px-4 py-3">
                <span className="text-sm text-muted">{t("Đổi trong suất cơm (không chọn thì bếp làm như thường)")}</span>
                <div className="flex flex-wrap gap-2">
                  {props.trayChoices.map((c) => (
                    <button key={c.code} type="button" aria-pressed={draft.choices.includes(c.code)} onClick={() => toggleChoice(c.code)} className="chip">
                      {t("{choice} thay {instead}", { choice: tr(locale, c.label), instead: tr(locale, c.instead).toLowerCase() })}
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
                <summary>{t("Gọi món khác thay suất cơm ({n, number})", { n: instead.length })}</summary>
                <div className="body flex flex-col gap-2.5">{instead.map((d) => radio(d))}</div>
              </details>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-2.5" aria-label={t("Lưu ý cho bếp")}>
          {props.nurseTags.length > 0 && (
            <div className="flex flex-col gap-1 rounded-xl bg-soft px-3.5 py-3">
              <span className="meta">{t("Kiêng khem điều dưỡng đã ghi")}</span>
              <span className="text-[15px] font-semibold">{props.nurseTags.map((x) => tr(locale, x.label)).join(", ")}</span>
            </div>
          )}
          {!noteOpen && (
            <button
              type="button"
              aria-expanded={false}
              onClick={() => setNoteOpen(true)}
              className="flex min-h-[52px] w-full items-center justify-between gap-2.5 rounded-xl border-[1.5px] border-dashed border-line bg-surface px-3.5 text-left text-[15px] font-semibold"
            >
              {familyOn(draft).length || draft.note.trim() ? (
                <span className="min-w-0">
                  {t("Đã báo bếp: {list}", { list: [...familyOn(draft).map((x) => tr(locale, x.label)), draft.note.trim()].filter(Boolean).join(" · ") })}
                </span>
              ) : (
                <span>{t("Có dị ứng, hoặc phải kiêng vì bệnh, tôn giáo?")}</span>
              )}
              <span className="flex-none text-primary">{familyOn(draft).length || draft.note.trim() ? t("Sửa") : t("Báo bếp")}</span>
            </button>
          )}
          <Collapse open={noteOpen} gap={0}>
            <div className="card flex flex-col gap-2.5 p-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-base font-semibold">{t("Báo bếp lưu ý")}</h3>
                <button type="button" aria-expanded onClick={() => setNoteOpen(false)} className="min-h-10 text-sm font-semibold text-primary">
                  {t("Thu gọn")}
                </button>
              </div>
              <span className="meta">{t("Chỉ chọn khi dị ứng, theo chỉ định của bác sĩ hoặc vì tôn giáo. Bếp không đổi món theo sở thích.")}</span>
              <div className="flex flex-wrap gap-2">
                {familyTags.map((x) => (
                  <button key={x.code} type="button" aria-pressed={draft.tags.includes(x.code)} onClick={() => toggleTag(x.code)} className="chip">
                    {tr(locale, x.label)}
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                maxLength={140}
                aria-label={t("Ghi chú dị ứng cho bếp")}
                placeholder={t("Ví dụ: dị ứng đậu phộng")}
                value={draft.note}
                onChange={(e) => setDraft((s) => ({ ...s, note: e.target.value }))}
                className="inp min-h-0 py-3 text-base"
              />
            </div>
          </Collapse>
        </section>

        <section className="card flex flex-col gap-2.5 p-4" aria-labelledby="khach-h">
          <div className="flex items-baseline justify-between">
            <h2 id="khach-h" className="text-lg font-semibold">{t("Suất khách")}</h2>
            <span className="pill pill-lock">{t("Có phí")}</span>
          </div>
          <span className="meta num">{t("{price} một suất, chọn món nào cũng vậy", { price: vnd(guestPrice) })}</span>
          {guestMain.map(guestRow)}
          {guestInstead.length > 0 && (
            <details className="more" open={guestInstead.some((d) => (props.initial.guests[d.dishId] ?? 0) > 0)}>
              <summary>{t("Món gọi thay suất cơm ({n, number})", { n: guestInstead.length })}</summary>
              <div className="body flex flex-col">{guestInstead.map(guestRow)}</div>
            </details>
          )}
          <Collapse open={guestCount > GUEST_CONFIRM_THRESHOLD} gap={10}>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-danger">
              <Icon name="warn" size={18} />
              {t("Trên 10 suất, kiểm tra lại")}
            </p>
          </Collapse>
        </section>
      </main>
      {footer(t("Lưu phiếu {meal}", { meal: mealLower }), () => {
        if (!draft.patientDishId) return setError(t("Chưa chọn món cho người bệnh"));
        submit(draft);
      })}
      {confirmSheet}
      {signSheet}
    </>
  );
}

function Same({ text }: { text: string }) {
  const t = useExtracted();
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border-[1.5px] border-line bg-surface px-4 py-3">
      <span className="text-base">{text}</span>
      <span className="flex items-center gap-1 text-sm text-ok">
        <Icon name="check" size={18} />
        {t("Giống nhau")}
      </span>
    </div>
  );
}
