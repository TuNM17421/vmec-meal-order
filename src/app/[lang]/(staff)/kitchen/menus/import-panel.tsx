"use client";

import { Seg } from "@/app/[lang]/_components/seg";
import Link from "next/link";
import { startTransition, useActionState, useRef, useState } from "react";
import type { Meal, MenuTrack } from "@prisma/client";
import { Icon } from "@/app/[lang]/_components/icons";
import { importMenuAction, type ImportState } from "../actions";
import { DishForm } from "../dish-form";
import { AiSuggestChips } from "../ai-suggest";
import { needsOwnReview } from "@/server/traits";
import { tr } from "@/i18n/server-text";
import { useExtracted, useLocale } from "next-intl";
import { useMealText } from "@/app/[lang]/_components/meal-text";
import { addDays, mondayOf, weekdayShort } from "@/server/time";

const MEALS: Meal[] = ["SANG", "TRUA", "TOI"];
const USUAL: Record<Meal, number> = { SANG: 3, TRUA: 6, TOI: 6 };
const TRACKS: MenuTrack[] = ["CHUNG", "O_CU"];
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

type Plan = NonNullable<NonNullable<ImportState>["plan"]>;
type Change = NonNullable<NonNullable<ImportState>["draft"]>["changes"][number];
type Slot = Plan["slots"][number];

function Step({ n, label, state }: { n: number; label: string; state: "done" | "cur" | "todo" }) {
  const dot = { done: "bg-primary text-white", cur: "bg-ink text-white", todo: "bg-soft text-muted" }[state];
  return (
    <span className={`flex items-center gap-2.5 text-base font-semibold ${state === "todo" ? "text-muted" : "text-ink"}`}>
      <span className={`flex size-[30px] items-center justify-center rounded-full ${dot}`}>{state === "done" ? "✓" : n}</span>
      {label}
    </span>
  );
}

function Photo({ dishId, version, name, w = 56 }: { dishId: number; version: number | null; name: string; w?: number }) {
  const t = useExtracted();
  const h = Math.round((w * 3) / 4);
  if (!version) {
    return (
      <span role="img" aria-label={name ? t("Chưa có ảnh {name}", { name }) : t("Chưa có ảnh")} className="im-no flex flex-none items-center justify-center rounded-lg" style={{ width: w, height: h }}>
        <Icon name="camera" size={Math.round(h * 0.5)} />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- ảnh đã cắt sẵn ở máy chủ
  return <img src={`/api/v1/dish-photos/${dishId}?width=160&v=${version}`} alt={t("Ảnh {name}", { name })} className="flex-none rounded-lg object-cover" style={{ width: w, height: h }} />;
}

/** Đăng thực đơn từ Excel (BEP02): 1 tải file kèm ảnh, 2 kiểm tra theo từng bữa, 3 đăng. */
export function ImportPanel({
  defaultWeek,
  templateHref,
  diets,
  ai = false,
}: {
  defaultWeek: { from: string; to: string };
  templateHref: string;
  diets: { code: string; name: string }[];
  /** AI đang bật: hiện thẻ "AI soạn nháp 2 tuần". */
  ai?: boolean;
}) {
  const [state, action, pending] = useActionState<ImportState, FormData>(importMenuAction, null);
  const t = useExtracted();
  const locale = useLocale();
  const mt = useMealText();
  const wd = (iso: string) => weekdayShort(iso, locale);
  const trackLabel = (k: MenuTrack) => (k === "O_CU" ? t("Thực đơn ở cữ") : t("Thực đơn chung"));
  const rowLabel = (row: number) => (row > 0 ? t("Dòng {row, number}: ", { row }) : "");
  const formRef = useRef<HTMLFormElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [reset, setReset] = useState(0);
  const [shownFor, setShownFor] = useState(-1);
  const [tab, setTab] = useState<Meal | null>(null);
  const [trackTab, setTrackTab] = useState<MenuTrack | null>(null);
  const [newDish, setNewDish] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [aiAccept, setAiAccept] = useState(false);
  const [weekTab, setWeekTab] = useState(0);

  // "Tải file khác" ẩn kết quả cũ cho tới lần kiểm tra sau.
  const shown = shownFor === reset ? state : null;
  const plan = shown?.plan;
  const published = shown?.published;
  const step = published ? 3 : plan ? 2 : 1;

  function submit(intent: "check" | "publish", useAi = false, draft?: string) {
    const form = formRef.current;
    if (!form || pending) return;
    const data = new FormData(form);
    data.set("intent", intent);
    // Nháp AI soạn: không cần file; khi đăng gửi lại đúng các dòng đã kiểm tra.
    const draftFor = draft ?? (intent === "publish" ? shown?.draft?.monday : undefined);
    if (draftFor) {
      data.delete("upload");
      data.delete("photos");
      data.set("draft", draftFor);
    }
    // File đọc bằng AI: kiểm tra thì gọi AI; đăng thì gửi lại đúng các dòng đã kiểm tra.
    if (useAi) data.set("useAi", "1");
    if (intent === "publish" && shown?.aiRows?.length) {
      data.set("useAi", "1");
      data.set("aiRows", JSON.stringify(shown.aiRows));
    }
    // Gợi ý AI từ lần kiểm tra: gửi lại khi đăng để gắn vào món mới (nhận luôn, hoặc chờ duyệt ở Danh mục món).
    if (intent === "publish" && shown?.ai?.length) {
      data.set("aiSuggest", JSON.stringify(shown.ai));
      data.set("aiAccept", aiAccept ? "1" : "0");
    }
    if (intent === "check") {
      setAiAccept(false);
      setWeekTab(0);
    }
    setShownFor(reset);
    startTransition(() => action(data));
  }

  const allDays = plan ? [...new Set(plan.slots.map((s) => s.serviceDate))].sort() : [];
  const week = allDays.length ? { from: allDays[0], to: allDays[allDays.length - 1] } : defaultWeek;
  // Hơn 7 ngày (nháp 2 tuần): xem từng tuần cho lưới đỡ dài.
  const weekStarts = [...new Set(allDays.map((d) => mondayOf(d)))];
  const curWeek = weekStarts[Math.min(weekTab, weekStarts.length - 1)];
  const days = weekStarts.length > 1 ? allDays.filter((d) => mondayOf(d) === curWeek) : allDays;
  const draft = shown?.draft;
  const changes = draft?.changes ?? [];
  // Gộp các lần đổi giống nhau (cùng món cũ, món mới, bữa, loại thực đơn) thành một dòng nhiều ngày.
  const groups = [...changes.reduce((m, c) => {
    const k = `${c.track}|${c.meal}|${c.from}|${c.to}`;
    m.set(k, [...(m.get(k) ?? []), c]);
    return m;
  }, new Map<string, Change[]>()).values()];
  const [allChanges, setAllChanges] = useState(false);
  const tracks = TRACKS.filter((k) => plan?.slots.some((s) => s.track === k));
  const curTrack = trackTab ?? tracks[0] ?? "CHUNG";
  const trackSlots = plan?.slots.filter((s) => s.track === curTrack) ?? [];
  const newBy = (meal: Meal) => trackSlots.filter((s) => s.meal === meal).reduce((n, s) => n + s.dishes.filter((d) => d.unknown).length, 0);
  const current = tab ?? "SANG";
  const allDishes = plan?.slots.flatMap((s) => s.dishes) ?? [];
  const unknown = [...new Map(plan?.slots.flatMap((s) => s.dishes.filter((d) => d.unknown).map((d) => [d.name.toLowerCase(), { name: d.name, where: `${wd(s.serviceDate)} ${dm(s.serviceDate)} ${mt.name(s.meal).toLowerCase()}` }] as const)) ?? []).values()];
  const noPhoto = new Set(allDishes.filter((d) => !d.unknown && !d.hasPhoto).map((d) => d.dishId)).size;
  const affectedSlots = plan?.slots.filter((s) => s.removed.some((r) => r.orders.length)).length ?? 0;
  const otherErrors = (shown?.rows ?? []).filter((r) => !/^(Chưa có món|No rice tray dish)/.test(r.message));
  const canPublish = !!plan && !shown?.rows?.length && !pending;
  const aiByName = new Map((shown?.ai ?? []).map((a) => [a.name.toLowerCase(), a]));
  // "Nhận tất cả" chỉ gắn luôn gợi ý chắc và có thẻ; còn lại chờ bếp duyệt từng món ở Danh mục món.
  const aiBulk = [...aiByName.values()].filter((a) => !needsOwnReview(a)).length;
  const dietName = Object.fromEntries(diets.map((d) => [d.code, d.name]));
  function evidenceText(c: Change): string {
    const e = c.evidence;
    switch (e.reason) {
      case "BO_THUA":
        return (
          t("Bỏ thừa {waste, number}/{collected, number} khay ({pct, number}%)", { waste: e.waste, collected: e.collected, pct: e.pct }) +
          (e.reasons.length ? ` · ${e.reasons.map((r) => `${tr(locale, r.label).toLowerCase()} ${r.count}`).join(", ")}` : "")
        );
      case "BI_CHE":
        return t("{low, number}/{rated, number} lượt đánh giá chê", { low: e.low, rated: e.rated });
      case "LAP_LAI":
        return e.nextTo ? t("Trùng món hôm trước hoặc hôm sau") : t("Lặp {n, number} bữa trong 2 tuần", { n: e.times });
      case "TRUNG_KIENG":
        return t("{n, plural, other {# người bệnh}} {what} đang nằm", { n: e.patients, what: tr(locale, e.restriction).toLowerCase() });
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line bg-surface px-8 py-4">
        <div className="flex flex-col gap-0.5">
          <h1 className="num text-2xl font-semibold">
            {t("Đăng thực đơn tuần {from} đến {to}", { from: dm(week.from), to: dm(week.to) })}
          </h1>
          <span className="meta">
            {draft
              ? t("Nháp AI dựa trên thực đơn {from} đến {to}; chưa đăng cho tới khi bấm Đăng", { from: dm(draft.base.from), to: dm(draft.base.to) })
              : t("Bữa có trong file được thay bằng đúng các món trong file; bữa không có giữ nguyên")}
          </span>
        </div>
        <div className="flex items-center gap-6">
          <Step n={1} label={t("Tải file")} state={step > 1 ? "done" : "cur"} />
          <Step n={2} label={t("Kiểm tra")} state={step > 2 ? "done" : step === 2 ? "cur" : "todo"} />
          <Step n={3} label={t("Đăng")} state={step === 3 ? "done" : "todo"} />
        </div>
      </div>

      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          submit("check");
        }}
        className="contents"
      >
        <input
          ref={uploadRef}
          type="file"
          name="upload"
          multiple
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/*"
          className="sr-only"
          tabIndex={-1}
          aria-label={t("Chọn file Excel và ảnh món")}
          onChange={() => submit("check")}
        />
        <input ref={photosRef} type="file" name="photos" multiple accept="image/*" className="sr-only" tabIndex={-1} aria-label={t("Thêm ảnh món")} onChange={() => submit("check")} />
      </form>

      {step === 1 && (
        <div className="flex flex-1 flex-col gap-6 px-8 py-6 lg:flex-row">
          <div className="flex flex-1 flex-col gap-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                const input = uploadRef.current;
                if (!input || !e.dataTransfer.files.length) return;
                const dt = new DataTransfer();
                for (const f of e.dataTransfer.files) dt.items.add(f);
                input.files = dt.files;
                submit("check");
              }}
              className={`flex min-h-[420px] flex-1 flex-col items-center justify-center gap-4 rounded-sheet border-[2.5px] border-dashed p-6 text-center ${
                drag ? "border-primary bg-primary-soft" : "border-muted bg-surface"
              }`}
            >
              <span className="text-primary">
                <Icon name="upload" size={56} />
              </span>
              <span className="text-2xl font-semibold">{t("Kéo file Excel và ảnh món vào đây")}</span>
              <span className="meta">{t("{xlsx} kèm ảnh {img} · đặt tên ảnh theo tên món, ví dụ “Cơm gà luộc.jpg”", { xlsx: ".xlsx", img: ".jpg, .png" })}</span>
              <button type="button" disabled={pending} onClick={() => uploadRef.current?.click()} className="btn btn-pri min-h-14">
                {pending ? t("Đang kiểm tra…") : t("Chọn file")}
              </button>
            </div>
            {shown && !shown.ok && (
              <div role="alert" className="alert-danger flex-col gap-1.5">
                <b className="text-lg">{shown.message}</b>
                {shown.rows?.slice(0, 8).map((r, i) => (
                  <span key={i} className="text-base">
                    {rowLabel(r.row)}
                    {r.message}
                  </span>
                ))}
                {shown.aiCanRead && (
                  <span className="mt-2 flex flex-wrap items-center gap-3">
                    <button type="button" disabled={pending} onClick={() => submit("check", true)} className="btn btn-ghost min-h-12 bg-surface">
                      <Icon name="sparkle" size={18} />
                      {pending ? "AI đang đọc…" : "Nhờ AI đọc file này"}
                    </button>
                    <span className="text-sm">AI chỉ đọc chữ trong các ô; kết quả hiện ở bước Kiểm tra để bạn xem trước khi đăng.</span>
                  </span>
                )}
              </div>
            )}
          </div>
          <aside className="flex w-full flex-none flex-col gap-3.5 lg:w-[340px]">
            {ai && (
              <div className="card flex flex-col gap-2.5 border border-primary/30 p-[18px]">
                <span className="flex items-center gap-2 text-lg font-semibold">
                  <Icon name="sparkle" size={20} className="text-primary" />
                  {t("AI soạn nháp 2 tuần")}
                </span>
                <span className="meta">
                  {t("{from} đến {to} · giữ thực đơn 2 tuần trước, chỉ đổi món bị bỏ thừa, bị chê, lặp hoặc trùng kiêng", {
                    from: dm(defaultWeek.from),
                    to: dm(addDays(defaultWeek.from, 13)),
                  })}
                </span>
                <button type="button" disabled={pending} onClick={() => submit("check", false, defaultWeek.from)} className="btn btn-ghost justify-start">
                  <Icon name="sparkle" size={18} />
                  {pending ? t("AI đang soạn…") : t("Soạn nháp")}
                </button>
              </div>
            )}
            <div className="card flex flex-col gap-2.5 p-[18px]">
              <span className="text-lg font-semibold">{t("Chưa có file?")}</span>
              <a href={templateHref} className="btn btn-ghost justify-start no-underline">
                <Icon name="file" />
                {t("Tải file mẫu")}
              </a>
              <Link href="/kitchen/menus" className="btn btn-ghost justify-start no-underline">
                <Icon name="edit" />
                {t("Sửa tay trên lưới")}
              </Link>
            </div>
            <details className="more card px-[18px] py-1">
              <summary>{t("File mẫu gồm gì?")}</summary>
              <div className="body">
                {t(
                  "Nhận thẳng file thực đơn của viện: dòng Ngày ghi các ngày theo cột, cột đầu ghi bữa. Mỗi trang tính là một loại thực đơn; trang có chữ “ở cữ” là thực đơn ở cữ. Cũng nhận file mẫu ba cột Ngày, Bữa, Món. Món chưa có trong danh mục được thêm khi đăng. Ảnh đặt tên trùng tên món; món đã có ảnh thì không cần gửi lại.",
                )}
              </div>
            </details>
          </aside>
        </div>
      )}

      {step === 2 && plan && (
        <div className="flex min-h-0 flex-1 flex-col gap-6 px-8 pt-[18px] pb-6 lg:flex-row">
          <main className="flex min-w-0 flex-1 flex-col gap-3">
            {!draft && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-lg">
                  <b>{shown?.fileName}</b>{" "}
                  <span className="meta num">· {t("{rows, plural, other {# dòng}} trong file, {n, plural, other {# món}} khác nhau", { rows: shown?.dishCount ?? 0, n: allDishes.length })}</span>
                </span>
                <span className="meta">{t("Mỗi hàng một món, đọc dọc để so các ngày")}</span>
              </div>
            )}
            {!draft && !!shown?.aiRows?.length && (
              <p className="note flex items-center gap-2 border border-primary/30 text-base">
                <Icon name="sparkle" size={18} className="flex-none text-primary" />
                <span>
                  <b>AI đã đọc file này</b> (file khác mẫu). Xem kỹ ngày, bữa và tên món ở từng bữa trước khi đăng; sai thì sửa file theo mẫu rồi tải lại.
                </span>
              </p>
            )}
            {(tracks.length > 1 || weekStarts.length > 1) && (
              <div className="flex flex-wrap items-center gap-2">
                {tracks.length > 1 && (
                  <div role="tablist" aria-label={t("Loại thực đơn")} className="flex gap-2">
                    {tracks.map((k) => (
                      <button key={k} role="tab" type="button" aria-selected={k === curTrack} onClick={() => setTrackTab(k)} className={`chip ${k === curTrack ? "on" : ""}`}>
                        {trackLabel(k)}
                      </button>
                    ))}
                  </div>
                )}
                {tracks.length > 1 && weekStarts.length > 1 && <span aria-hidden className="mx-1 h-6 w-px bg-line" />}
                {weekStarts.length > 1 && (
                  <div role="tablist" aria-label={t("Tuần")} className="flex gap-2">
                    {weekStarts.map((w, i) => (
                      <button key={w} role="tab" type="button" aria-selected={w === curWeek} onClick={() => setWeekTab(i)} className={`chip num ${w === curWeek ? "on" : ""}`}>
                        {`${dm(w)}–${dm(addDays(w, 6))}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <Seg role="tablist" className="grid grid-cols-3 seg">
              {MEALS.map((m) => {
                const n = newBy(m);
                const perDay = Math.max(0, ...trackSlots.filter((s) => s.meal === m).map((s) => s.dishes.length));
                const on = m === current;
                return (
                  <button
                    key={m}
                    role="tab"
                    type="button"
                    aria-selected={on}
                    onClick={() => setTab(m)}
                    className={`flex min-h-14 items-center gap-2.5 rounded-ctl-in px-4 text-base ${on ? "bg-surface shadow-thumb" : ""}`}
                  >
                    <b className="text-lg">{mt.name(m)}</b>
                    <span className="meta num">{perDay ? t("{n, number} món/ngày", { n: perDay }) : t("không đổi")}</span>
                    {n ? (
                      <span className="ml-auto flex h-[26px] items-center rounded-full bg-ink px-2.5 text-sm font-bold text-white">{t("{n, number} mới", { n })}</span>
                    ) : (
                      <span className="ml-auto flex size-[26px] items-center justify-center rounded-full bg-primary text-sm font-bold text-white">✓</span>
                    )}
                  </button>
                );
              })}
            </Seg>
            <Matrix
              days={days}
              slots={trackSlots.filter((s) => s.meal === current)}
              meal={current}
              plain={!!draft}
              aiChanged={new Set(changes.filter((c) => c.track === curTrack && c.meal === current).map((c) => `${c.serviceDate}|${c.to}`))}
            />
            <div className="flex flex-wrap items-center gap-[18px] pt-0.5">
              {draft ? (
                changes.length > 0 && <Legend cls="bg-primary-soft shadow-[inset_0_0_0_2px_var(--color-primary)]">{t("AI đổi món")}</Legend>
              ) : (
                <>
                  <Legend cls="shadow-[inset_0_0_0_2px_var(--color-primary)] bg-primary-soft">{t("Món mới, thêm vào danh mục khi đăng")}</Legend>
                  <Legend cls="shadow-[inset_0_0_0_2px_var(--color-ink)] bg-soft">{t("Đổi so với bản đã đăng")}</Legend>
                </>
              )}
              <Legend cls="im-no">{t("Chưa có ảnh · vẫn đăng được")}</Legend>
            </div>
          </main>

          <aside className="flex w-full flex-none flex-col gap-3.5 lg:w-[340px]">
            <div className="card flex flex-col gap-3 p-[18px]">
              <span className="text-lg font-semibold">{t("Kết quả kiểm tra")}</span>
              {draft ? (
                <Stat label={t("Bữa trong nháp")} value={plan.slots.length} cls="text-primary" />
              ) : (
                <>
                  <Stat label={t("Món có trong danh mục")} value={allDishes.filter((d) => !d.unknown).length} cls="text-primary" />
                  <Stat label={t("Món mới thêm vào danh mục")} value={plan.newDishes} cls="text-ink" />
                </>
              )}
              <Stat label={t("Lỗi cần sửa")} value={shown?.rows?.length ?? 0} cls="text-danger" />
              <Stat label={t("Bữa đổi ảnh hưởng phòng")} value={affectedSlots} cls="text-ink" />
              {!draft && <Stat label={t("Món chưa có ảnh")} value={noPhoto} cls="text-muted" />}
            </div>
            {shown?.draft && (
              <details open={changes.length > 0} className="more card px-4 py-1">
                <summary>{changes.length ? t("AI đổi {n, plural, other {# chỗ}}", { n: changes.length }) : t("AI không đổi món nào")}</summary>
                <div className="body flex flex-col divide-y divide-line">
                  {!changes.length && <span className="meta">{t("Số liệu 2 tuần trước chưa cho thấy món nào cần đổi; nháp giữ nguyên thực đơn nền.")}</span>}
                  {(allChanges ? groups : groups.slice(0, 5)).map((g) => {
                    const c = g[0];
                    return (
                      <button
                        key={`${c.track}${c.meal}${c.from}${c.to}`}
                        type="button"
                        onClick={() => {
                          setTrackTab(c.track);
                          setTab(c.meal);
                          setWeekTab(Math.max(0, weekStarts.indexOf(mondayOf(c.serviceDate))));
                        }}
                        className="flex flex-col gap-0.5 py-2 text-left hover:bg-soft"
                      >
                        <span className="text-base leading-6">
                          <span className="text-muted line-through">{c.from}</span> → <b>{c.to}</b>
                        </span>
                        <span className="meta num">
                          {mt.name(c.meal)} {g.map((x) => dm(x.serviceDate)).join(", ")}
                          {tracks.length > 1 && c.track === "O_CU" && ` · ${t("ở cữ")}`} · {evidenceText(c)}
                        </span>
                      </button>
                    );
                  })}
                  {groups.length > 5 && (
                    <button type="button" onClick={() => setAllChanges((v) => !v)} className="py-2 text-left text-sm font-semibold text-primary">
                      {allChanges ? t("Thu gọn") : t("Xem thêm {n, number}", { n: groups.length - 5 })}
                    </button>
                  )}
                  {changes.some((c) => c.meal !== "SANG" && (c.evidence.reason === "BO_THUA" || c.evidence.reason === "BI_CHE")) && (
                    <span className="meta pt-2">{t("Trưa, tối tính theo cả suất cơm có món đó.")}</span>
                  )}
                </div>
              </details>
            )}
            {plan.clashes.length > 0 && (
              <div className="card flex flex-col gap-2 border-2 border-danger p-[18px]">
                <span className="flex items-center gap-2 text-lg font-semibold text-danger">
                  <Icon name="warn" size={20} />
                  {t("Trùng kiêng khem của bệnh nhân đang nằm")}
                </span>
                {plan.clashes.slice(0, 8).map((c) => (
                  <span key={`${c.serviceDate}${c.meal}${c.track}${c.dish}${c.restriction}`} className={`text-base ${c.maybe ? "text-d-dtd" : ""}`}>
                    {t("{n, plural, other {# bệnh nhân}} {what} sẽ gặp {dish} ở bữa {meal} {date}", { n: c.patients, what: tr(locale, c.restriction).toLowerCase(), dish: c.dish, meal: mt.name(c.meal).toLowerCase(), date: dm(c.serviceDate) })}
                    {c.maybe && ` ${t("(có thể, theo AI gợi ý)")}`}
                  </span>
                ))}
                {plan.clashes.length > 8 && <span className="meta">{t("Còn {n, plural, other {# dòng}} nữa", { n: plan.clashes.length - 8 })}</span>}
                <span className="meta">{t("Vẫn đăng được; người nhà, PVP và điều dưỡng sẽ thấy cảnh báo khi chọn món.")}</span>
              </div>
            )}
            {shown?.photos && (
              <p className="note text-sm">
                {t("Đã gắn {n, plural, other {# ảnh}}", { n: shown.photos.saved.length })}
                {shown.photos.unmatched.length > 0 &&
                  `; ${t("{n, plural, other {# ảnh}} không khớp tên món nào: {names}", { n: shown.photos.unmatched.length, names: shown.photos.unmatched.slice(0, 3).join(", ") })}`}
              </p>
            )}
            {shown?.draft
              ? !!shown.skipped?.length && (
                  <details className="more card px-4 py-1">
                    <summary>{t("{n, plural, other {# đề xuất}} của AI bị bỏ vì không qua kiểm tra", { n: shown.skipped.length })}</summary>
                    <div className="body flex flex-col gap-1.5">
                      {shown.skipped.map((x) => (
                        <span key={x} className="text-sm">
                          {x}
                        </span>
                      ))}
                    </div>
                  </details>
                )
              : shown?.skipped?.map((x) => (
                  <p key={x} className="note text-sm">
                    {x}
                  </p>
                ))}
            {unknown.length > 0 && (
              <details className="more card px-4 py-1">
                <summary>{t("{n, plural, other {# món mới}} sẽ vào danh mục", { n: unknown.length })}</summary>
                <div className="body flex flex-col gap-2">
                  <span className="meta">
                    {aiByName.size
                      ? t("AI gợi ý nhóm món, thẻ thành phần và chế độ ăn. Nhận tất cả thì gắn luôn khi đăng các gợi ý chắc và có thẻ; gợi ý không chắc hoặc không có thẻ vẫn chờ duyệt từng món ở Danh mục món. Muốn sửa riêng món nào thì bấm tên món.")
                      : t("Nhóm món đoán theo tên, chưa gắn chế độ ăn. Muốn chọn trước thì bấm tên món; sửa sau ở Danh mục món cũng được.")}
                  </span>
                  {aiBulk > 0 && (
                    <button type="button" aria-pressed={aiAccept} onClick={() => setAiAccept((v) => !v)} className="chip min-h-11 self-start text-sm">
                      {aiAccept ? t("✓ Đã nhận tất cả gợi ý AI") : t("Nhận tất cả gợi ý AI ({n, plural, other {# món}})", { n: aiBulk })}
                    </button>
                  )}
                  {unknown.map((u) => {
                    const s = aiByName.get(u.name.toLowerCase());
                    return (
                      <div key={u.name} className="flex flex-col gap-1 rounded-lg px-2 py-1.5 hover:bg-soft">
                        <button
                          type="button"
                          onClick={() => {
                            setNewDish(u.name);
                            dialogRef.current?.showModal();
                          }}
                          className="flex flex-col items-start text-left"
                        >
                          <b className="text-base">{u.name}</b>
                          <span className="meta num">{u.where}</span>
                        </button>
                        {s && <AiSuggestChips category={s.category} traits={s.traits} diets={s.diets} unsure={s.unsure} dietName={dietName} />}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
            {otherErrors.length > 0 && (
              <div role="alert" className="alert-danger flex-col gap-1">
                {otherErrors.slice(0, 5).map((r, i) => (
                  <span key={i} className="text-base">
                    {rowLabel(r.row)}
                    {r.message}
                  </span>
                ))}
              </div>
            )}
            {noPhoto > 0 && !draft && (
              <div className="card flex flex-col gap-2.5 px-4 py-3.5">
                <div className="flex items-center gap-2.5">
                  <Photo dishId={0} version={null} name="" w={40} />
                  <span className="text-base">
                    <b>{t("{n, plural, other {# món}} chưa có ảnh", { n: noPhoto })}</b>
                    <br />
                    <span className="meta">{t("Điện thoại người nhà hiện khung trống")}</span>
                  </span>
                </div>
                <button type="button" disabled={pending} onClick={() => photosRef.current?.click()} className="btn btn-ghost btn-sm">
                  {t("Thêm ảnh hàng loạt")}
                </button>
              </div>
            )}
            <div className="mt-auto flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  formRef.current?.reset();
                  setReset((r) => r + 1);
                  setTab(null);
                }}
                className="btn btn-ghost"
              >
                {draft ? t("Quay lại") : t("Tải file khác")}
              </button>
              <button type="button" disabled={!canPublish} onClick={() => submit("publish")} className="btn btn-pri min-h-[60px]">
                {pending ? t("Đang xử lý…") : t("Đăng thực đơn")}
              </button>
              {!!shown?.rows?.length && <p className="meta text-center text-xs">{t("Sửa hết lỗi để đăng")}</p>}
            </div>
          </aside>
        </div>
      )}

      {step === 3 && plan && published && (
        <div className="flex flex-1 flex-col items-center justify-center gap-[22px] p-6">
          <span className="flex size-[88px] items-center justify-center rounded-full bg-primary text-white">
            <Icon name="check" size={48} strokeWidth={2.6} />
          </span>
          <h2 className="text-2xl font-semibold">{t("Đã đăng · bệnh nhân đặt được ngay")}</h2>
          <div className="grid grid-cols-3 gap-3.5">
            <BigStat label={published.newDishes ? t("Món thêm vào thực đơn · {n, plural, other {# món mới}} vào danh mục", { n: published.newDishes }) : t("Món thêm vào thực đơn")} value={`+${published.added}`} cls="text-primary" />
            <BigStat label={t("Món bỏ")} value={`−${published.removed}`} />
            <BigStat label={t("Phiếu phải chọn lại")} value={String(published.flagged)} cls="text-d-dtd" warn={published.flagged > 0} />
          </div>
          {!!(published.aiApplied || published.aiPending) && (
            <p className="note flex flex-wrap items-center gap-2 text-base">
              {published.aiAccepted
                ? `Đã gắn thẻ theo gợi ý AI cho ${published.aiApplied} món mới.` +
                  (published.aiPending ? ` ${published.aiPending} món AI không chắc hoặc không có thẻ đang chờ duyệt từng món.` : "")
                : `${published.aiApplied} món mới có gợi ý thẻ của AI đang chờ duyệt.`}
              <Link href={published.aiAccepted && !published.aiPending ? "/kitchen/dishes" : "/kitchen/dishes?tag=ai"} className="font-semibold">
                {published.aiAccepted && !published.aiPending ? "Xem ở Danh mục món" : "Duyệt ở Danh mục món"}
              </Link>
            </p>
          )}
          {plan.slots.some((s) => s.removed.length) && (
            <div className="card w-[688px] max-w-full px-5 py-1">
              {plan.slots
                .flatMap((s) => s.removed.map((r) => ({ s, r })))
                .slice(0, 8)
                .map(({ s, r }, i, arr) => (
                  <div key={`${s.serviceDate}${s.meal}${r.dishId}`} className={`grid grid-cols-[120px_minmax(0,1fr)_auto] items-center gap-3 py-3.5 ${i < arr.length - 1 ? "border-b border-line" : ""}`}>
                    <span className="text-base text-muted">
                      {wd(s.serviceDate)} {dm(s.serviceDate)} {mt.name(s.meal).toLowerCase()}
                    </span>
                    <span className="truncate text-lg">
                      {t("Bỏ {name}", { name: r.name })} · {r.orders.length ? t("{n, plural, other {# phiếu}} đã chọn", { n: r.orders.length }) : t("chưa ai chọn")}
                    </span>
                    {r.orders.length ? <span className="pill pill-todo">{t("PVP hỏi lại")}</span> : <span className="meta">{t("Không ảnh hưởng")}</span>}
                  </div>
                ))}
            </div>
          )}
          <div className="flex gap-3">
            <Link href="/kitchen/menus" className="btn btn-pri no-underline">
              {t("Xem thực đơn tuần")}
            </Link>
            <button
              type="button"
              onClick={() => {
                formRef.current?.reset();
                setReset((r) => r + 1);
              }}
              className="btn btn-ghost"
            >
              {t("Đăng file khác")}
            </button>
          </div>
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-label={t("Thêm món vào danh mục")}
        className="dlg"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-semibold">{t("Thêm món mới")}</h2>
          <button type="button" aria-label={t("Đóng")} onClick={() => dialogRef.current?.close()} className="flex size-11 items-center justify-center rounded-xl text-muted hover:bg-soft">
            <Icon name="close" />
          </button>
        </div>
        {newDish !== null && (
          <DishForm
            key={newDish}
            diets={diets}
            value={{ name: newDish, category: "com", diets: ["BT"] }}
            note={t("Món mới trong file thực đơn")}
            submitLabel={t("Lưu và kiểm tra lại file")}
            onSaved={() => {
              dialogRef.current?.close();
              setNewDish(null);
              submit("check");
            }}
          />
        )}
      </dialog>
    </div>
  );
}

function Legend({ cls, children }: { cls: string; children: string }) {
  return (
    <span className="flex items-center gap-2 text-sm text-muted">
      <i className={`h-3.5 w-[18px] rounded ${cls}`} />
      {children}
    </span>
  );
}

function Stat({ label, value, cls }: { label: string; value: number; cls: string }) {
  return (
    <div className="flex justify-between text-lg">
      <span>{label}</span>
      <span className={`num font-bold ${cls}`}>{value}</span>
    </div>
  );
}

function BigStat({ label, value, cls, warn }: { label: string; value: string; cls?: string; warn?: boolean }) {
  return (
    <div className={`flex w-[220px] flex-col gap-1 rounded-ctl bg-surface px-4 py-3.5 ${warn ? "border-2 border-d-dtd" : "border border-line"}`}>
      <span className="meta">{label}</span>
      <b className={`num text-3xl leading-[38px] ${cls ?? ""}`}>{value}</b>
    </div>
  );
}

function Matrix({ days, slots, meal, aiChanged, plain }: { days: string[]; slots: Slot[]; meal: Meal; aiChanged?: Set<string>; plain?: boolean }) {
  const bySlot = new Map(slots.map((s) => [s.serviceDate, s]));
  // Chỉ đủ hàng cho ngày nhiều món nhất: không để hàng trống chiếm chỗ.
  const rows = Math.max(1, ...slots.map((s) => s.dishes.length));
  const removed = slots.some((s) => s.removed.length);
  const t = useExtracted();
  const locale = useLocale();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] table-fixed border-separate border-spacing-1">
        <thead>
          <tr>
            <th className="w-[52px]" />
            {days.map((d) => (
              <th key={d} scope="col" className="px-1.5 pb-0.5 text-left text-sm font-medium text-muted">
                <b className="text-base text-ink">{weekdayShort(d, locale)}</b> <span className="num">{dm(d)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, i) => (
            <tr key={i}>
              <th scope="row" className="px-1 text-left align-middle text-sm font-bold text-muted">
                {i + 1}
              </th>
              {days.map((day) => {
                const s = bySlot.get(day);
                const d = s?.dishes[i];
                if (!s) {
                  return (
                    <td key={day} className="rounded-xl bg-soft p-2 align-top text-sm text-muted">
                      {i === 0 ? t("Không đổi") : ""}
                    </td>
                  );
                }
                if (!d) return <td key={day} className="rounded-xl border border-dashed border-line p-2" />;
                const byAi = aiChanged?.has(`${day}|${d.name}`);
                const cls = byAi
                  ? "bg-primary-soft shadow-[inset_0_0_0_3px_var(--color-primary)]"
                  : d.unknown
                  ? "bg-primary-soft shadow-[inset_0_0_0_2px_var(--color-primary)]"
                  : d.isNew && !plain
                    ? "bg-soft shadow-[inset_0_0_0_2px_var(--color-ink)]"
                    : "border border-line bg-surface";
                const firstNew = !plain && d.isNew && !d.unknown && s.dishes.findIndex((x) => x.isNew && !x.unknown) === i;
                const replaced = s.removed.reduce((n, r) => n + r.orders.length, 0);
                return (
                  <td key={day} className={`rounded-xl p-2 align-top ${cls}`}>
                    <span className="flex flex-col gap-1.5">
                      <Photo dishId={d.dishId} version={d.photoVersion} name={d.name} />
                      <span className="line-clamp-3 text-sm leading-[19px] font-semibold [overflow-wrap:anywhere]" title={d.name}>
                        {d.name}
                      </span>
                    </span>
                    {d.unknown && <span className="mt-1.5 inline-flex max-w-full items-center rounded-xl bg-surface px-2 py-0.5 text-xs leading-4 font-semibold text-primary">{t("Món mới")}</span>}
                    {byAi && (
                      <span className="mt-1.5 inline-flex h-[22px] max-w-full items-center gap-1 truncate rounded-full bg-primary px-2 text-xs font-semibold text-white">
                        <Icon name="sparkle" size={12} />
                        {t("AI đổi")}
                      </span>
                    )}
                    {firstNew && !byAi && (
                      <span
                        className="mt-1.5 inline-flex h-[22px] max-w-full items-center truncate rounded-full bg-surface px-2 text-xs font-semibold"
                        title={s.removed.length ? t("Thay {names}", { names: s.removed.map((r) => r.name).join(", ") }) : t("Món mới")}
                      >
                        {s.removed.length ? `${t("Thay món")}${replaced ? ` · ${t("{n, plural, other {# phiếu}}", { n: replaced })}` : ""}` : t("Món mới")}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
          {removed && (
            <tr>
              <th scope="row" className="px-1.5 text-left align-top text-sm font-bold text-muted">
                {t("Bỏ")}
              </th>
              {days.map((day) => {
                const s = bySlot.get(day);
                return (
                  <td key={day} className="px-2.5 align-top text-sm text-muted">
                    {s?.removed.map((r) => (
                      <span key={r.dishId} className="block line-through">
                        {r.name}
                        {r.orders.length > 0 && <span className="no-underline"> · {t("{n, plural, other {# phiếu}}", { n: r.orders.length })}</span>}
                      </span>
                    ))}
                  </td>
                );
              })}
            </tr>
          )}
        </tbody>
      </table>
      {slots.some((s) => s.overLimit) && <p className="meta px-1.5">{t("Có ngày nhiều món hơn thường lệ ({n, number} món); vẫn đăng được", { n: USUAL[meal] })}</p>}
    </div>
  );
}
