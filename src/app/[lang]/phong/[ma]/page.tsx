import { Seg } from "@/app/[lang]/_components/seg";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { copyCandidates, patientDay, patientDays, roomGate, type PatientContext, type PatientMeal } from "@/server/patient";
import { currentPatient } from "@/server/patient-session";
import { upcomingOrders } from "@/server/orders";
import { isServed, rateableMeals } from "@/server/feedback";
import { TRAY_CHOICE_LABEL } from "@/server/options";
import { shortDay, vnTime, vnToday, addDays } from "@/server/time";
import { ActionForm, NoticeArea, SubmitButton } from "@/app/[lang]/_components/action-form";
import type { ActionState } from "@/server/action-result";
import { Icon } from "@/app/[lang]/_components/icons";
import { AnimatedCard, AnimatedGroup } from "@/app/[lang]/_components/motion";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { RestrictionPill } from "@/app/[lang]/_components/diet";
import { copyTodayAction, patientSnoozeAction } from "./actions";
import { surveyDue } from "@/server/app-feedback";
import { CodeForm } from "./code-form";
import { LanguageToggle } from "@/app/[lang]/_components/language-switch";
import { PatientHeader, PatientShell, StatusScreen, cutoffLabel, vnd } from "./ui";
import { useExtracted, useLocale } from "next-intl";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";
import { useMealText } from "@/app/[lang]/_components/meal-text";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Suất ăn tại phòng") };
}

/** Trang QR dán ở phòng. Chưa có phiên: nhập mã (BN01). Có phiên: ba bữa theo ngày (BN02). */
export default function RoomPage({ params, searchParams }: PageProps<"/[lang]/phong/[ma]">) {
  return (
    <PatientShell>
      <NoticeArea>
        <Suspense
          fallback={
            <div className="flex flex-col gap-3 p-5">
              <CardSkeleton rows={2} />
              <CardSkeleton rows={2} />
            </div>
          }
        >
          <Room params={params} searchParams={searchParams} />
        </Suspense>
      </NoticeArea>
    </PatientShell>
  );
}

async function Room({ params, searchParams }: Pick<PageProps<"/[lang]/phong/[ma]">, "params" | "searchParams">) {
  await connection();
  const { ma } = await params;
  const patient = await currentPatient(ma);
  if (patient) {
    const sp = await searchParams;
    return <Overview qrToken={ma} patient={patient} ngay={typeof sp.ngay === "string" ? sp.ngay : undefined} />;
  }
  const t = await getExtracted();
  const gate = await roomGate(db, { qrToken: ma });
  if (gate.kind === "invalid") {
    return (
      <>
        <PatientHeader title={t("Suất ăn tại phòng")} roomCode="?" />
        <StatusScreen icon="warn" title={t("Mã QR không đúng")}>
          <p className="text-base text-muted">{t("Mã QR này không thuộc phòng nào. Hãy quét lại mã dán ở đầu giường hoặc hỏi điều dưỡng khoa.")}</p>
        </StatusScreen>
      </>
    );
  }
  if (gate.kind === "empty") {
    return (
      <>
        <PatientHeader title={t("Suất ăn tại phòng")} roomCode={gate.roomCode} />
        <StatusScreen
          icon="bed"
          title={t("Phòng chưa có bệnh nhân")}
          footer={
            <>
              <Link href={`/phong/${ma}`} className="btn btn-ghost min-h-14 w-full">
                <Icon name="refresh" />
                {t("Tải lại")}
              </Link>
              <p className="meta text-center">{t("Vừa nhập viện? Hỏi điều dưỡng khoa")}</p>
            </>
          }
        >
          <p className="text-base text-muted">{t("Điều dưỡng chưa nhận bệnh nhân vào phòng này")}</p>
        </StatusScreen>
      </>
    );
  }
  if (gate.kind === "locked") {
    return (
      <>
        <PatientHeader title={t("Suất ăn tại phòng")} roomCode={gate.roomCode} />
        <StatusScreen icon="lock" tone="danger" title={t("Tạm khóa 15 phút")}>
          <p className="text-base text-muted">{t("Đã nhập sai mã 5 lần")}</p>
          <div className="card px-6 py-3.5">
            <span className="meta">{t("Thử lại lúc")}</span>
            <div className="num text-[34px] font-bold">{vnTime(gate.lockedUntil)}</div>
          </div>
          <details className="more">
            <summary>{t("Cần đặt ngay?")}</summary>
            <div className="body">{t("Hỏi điều dưỡng khoa. Điều dưỡng mở khóa, cho biết mã, hoặc đặt giúp.")}</div>
          </details>
          <Link href={`/phong/${ma}`} className="btn btn-ghost btn-sm">
            <Icon name="refresh" size={20} />
            {t("Tải lại")}
          </Link>
        </StatusScreen>
      </>
    );
  }
  return (
    <>
      <PatientHeader title={t("Suất ăn tại phòng")} roomCode={gate.roomCode} />
      <CodeForm qrToken={ma} pidCode={gate.pidCode} />
    </>
  );
}

async function Overview({ qrToken, patient, ngay }: { qrToken: string; patient: PatientContext; ngay?: string }) {
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const now = new Date();
  const today = vnToday(now);
  const base = `/phong/${qrToken}`;
  const [days, tags, admission] = await Promise.all([
    patientDays(db),
    db.restrictionTag.findMany(),
    db.admission.findUniqueOrThrow({ where: { id: patient.admissionId }, select: { plannedDischargeAt: true } }),
  ]);
  const tagLabel = new Map(tags.map((t) => [t.code, t.label]));
  const todayMeals = await patientDay(db, { admissionId: patient.admissionId, dietCode: patient.dietCode, date: today });

  // Mặc định: hôm nay nếu còn bữa đặt được, không thì ngày mai.
  const pick = days.find((d) => d.date === ngay && d.hasMenu)?.date;
  const date = pick ?? (todayMeals.some((m) => !m.locked && m.dishes.length) ? today : addDays(today, 1));
  const meals = date === today ? todayMeals : await patientDay(db, { admissionId: patient.admissionId, dietCode: patient.dietCode, date });
  const copy = date > today ? copyCandidates(todayMeals, meals) : [];
  const firstTodo = meals.find((m) => !m.locked && m.dishes.length && (!m.order || m.order.cancelled || m.order.needsReview));
  // Bữa còn hủy được (chưa chốt) từ hôm nay trở đi, để nhắc người sắp ra viện.
  const cancellable = (await upcomingOrders(db, { admissionId: patient.admissionId })).filter((o) => !o.locked).length;
  // Bữa vừa phát chưa đánh giá (BN08), mới nhất trước.
  const toRate = (await rateableMeals(db, { admissionId: patient.admissionId })).find((m) => !m.rating);
  // Mời góp ý về app: chỉ khi không còn bữa chờ đánh giá, để mỗi lần chỉ một thẻ mời.
  const askSurvey = !toRate && (await surveyDue(db, { kind: "patient", admissionId: patient.admissionId, roomCode: patient.roomCode }, now));

  return (
    <>
      <PatientHeader
        title={t("Suất ăn của bạn")}
        patient={patient}
        right={
          <Link href={`${base}/thuc-don`} aria-label={t("Thực đơn tuần")} className="flex size-12 items-center justify-center rounded-xl border border-line text-ink">
            <Icon name="list" />
          </Link>
        }
      />
      <main className="flex flex-1 flex-col gap-3.5 px-5 pt-3.5 pb-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-base">{t.rich("Đặt suất ăn cho <b>{name}</b>", { name: patient.label, b: (c) => <b>{c}</b> })}</p>
          <LanguageToggle className="flex-none" />
        </div>
        {admission.plannedDischargeAt && cancellable > 0 && (
          <Link href={`${base}/huy`} className="alert-danger items-center no-underline">
            <Icon name="warn" />
            <span className="flex flex-1 flex-col">
              <b className="text-base">{t("Sắp ra viện lúc {at}?", { at: cutoffLabel(admission.plannedDischargeAt, now) })}</b>
              <span className="text-sm">{t("Tự hủy bữa chưa chốt. Không hủy vẫn tính phí.")}</span>
            </span>
            <Icon name="right" />
          </Link>
        )}
        {toRate && (
          <Link href={`${base}/danh-gia?phieu=${toRate.orderId}`} className="card flex min-h-16 items-center gap-3 px-4 py-3 text-ink no-underline">
            <span aria-hidden className="text-[28px] leading-none text-[#f5a623]">★</span>
            <span className="flex min-w-0 flex-1 flex-col">
              <b className="text-base">
                {toRate.date === today
                  ? t("{meal} hôm nay thế nào?", { meal: mt.title(toRate.meal) })
                  : t("{meal} hôm qua thế nào?", { meal: mt.title(toRate.meal) })}
              </b>
              <span className="meta truncate">{toRate.dish} · {t("chạm để đánh giá")}</span>
            </span>
            <Icon name="right" />
          </Link>
        )}
        {askSurvey && (
          <div className="card flex flex-col gap-3 px-4 py-3">
            <Link href={`${base}/gop-y`} className="flex min-h-12 items-center gap-3 text-ink no-underline">
              <Icon name="chat" />
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="text-base">{t("Đặt món trên điện thoại có dễ không?")}</b>
                <span className="meta">{t("30 giây góp ý · chạm để trả lời")}</span>
              </span>
              <Icon name="right" />
            </Link>
            <ActionForm action={patientSnoozeAction.bind(null, qrToken)} notice="page" className="flex justify-end border-t border-line pt-2">
              <SubmitButton variant="secondary" className="btn-sm min-h-11">
                {t("Để sau")}
              </SubmitButton>
            </ActionForm>
          </div>
        )}
        <Seg as="nav" aria-label={t("Chọn ngày")} className="grid grid-cols-4 gap-1 rounded-[14px] bg-soft p-1">
          {days.map((d, i) => {
            const on = d.date === date;
            const text = i === 0 ? t("Hôm nay") : i === 1 && locale !== "en" ? t("Mai") : shortDay(d.date, locale).split(" ")[0];
            const inner = (
              <>
                {text}
                {i > 0 && <b className={`num ${on ? "text-primary" : "text-ink"}`}>{d.date.slice(8, 10)}/{d.date.slice(5, 7)}</b>}
              </>
            );
            const cls = `flex min-h-12 items-center justify-center gap-1 rounded-[11px] px-1.5 text-sm font-medium whitespace-nowrap no-underline ${
              on ? "bg-surface text-primary shadow-[0_1px_3px_rgba(28,42,56,.2)]" : "text-muted"
            }`;
            return d.hasMenu ? (
              <Link key={d.date} href={`${base}?ngay=${d.date}`} aria-current={on ? "date" : undefined} className={cls}>
                {inner}
              </Link>
            ) : (
              <span key={d.date} aria-disabled title={t("Bếp chưa đăng thực đơn")} className={`${cls} opacity-50`}>
                {inner}
              </span>
            );
          })}
        </Seg>

        <AnimatedGroup>
          {meals.map((m) => (
            <MealCard
              key={m.meal}
              m={m}
              base={base}
              date={date}
              tagLabel={tagLabel}
              focus={m === firstTodo}
              served={isServed(date, m.meal, now)}
              copy={copy.find((c) => c.meal === m.meal)?.dish}
              copyAction={copyTodayAction.bind(null, qrToken)}
            />
          ))}
        </AnimatedGroup>

        {!admission.plannedDischargeAt && cancellable > 0 && (
          <Link href={`${base}/huy`} className="meta mx-auto min-h-11 content-center text-[15px] font-semibold text-primary">
            {t("Sắp ra viện? Tự hủy bữa chưa chốt")}
          </Link>
        )}
        <Link href={`${base}/gop-y?loai=loi`} className="meta mx-auto min-h-11 content-center text-[15px] text-primary">
          {t("Trang chạy không đúng? Báo sự cố")}
        </Link>
      </main>
      <footer className="flex flex-none justify-center bg-surface px-5 py-3 shadow-[0_-2px_8px_rgba(28,42,56,.06)]">
        <p className="meta text-center">{t("Suất bệnh nhân đã gồm trong viện phí · suất khách tính thêm")}</p>
      </footer>
    </>
  );
}

function MealCard({
  m,
  base,
  date,
  tagLabel,
  focus,
  served,
  copy,
  copyAction,
}: {
  m: PatientMeal;
  base: string;
  date: string;
  tagLabel: Map<string, string>;
  focus: boolean;
  served: boolean;
  /** Món người bệnh đã đặt bữa này hôm nay, nếu đặt giống được. */
  copy?: string;
  copyAction: (s: ActionState, f: FormData) => Promise<ActionState>;
}) {
  const t = useExtracted();
  const locale = useLocale();
  const mt = useMealText();
  const href = `${base}/chon?ngay=${date}&bua=${m.meal}`;
  const o = m.order && !m.order.cancelled ? m.order : null;
  const title = mt.title(m.meal);
  let pill: React.ReactNode;
  if (m.locked && served && o) {
    pill = (
      <span className="pill pill-lock gap-1">
        <Icon name="check" size={16} />
        {t("Đã phát")}
      </span>
    );
  } else if (m.locked) {
    pill = (
      <span className="pill pill-lock gap-1">
        <Icon name="lock" size={16} />
        {t("Đã chốt {at}", { at: cutoffLabel(m.cutoffAt) })}
      </span>
    );
  } else if (o?.needsReview) pill = <span className="pill pill-warn">{t("Cần chọn lại")}</span>;
  else if (o) {
    pill = (
      <span className="pill gap-1 bg-ok-soft text-ok">
        <Icon name="check" size={16} />
        {t("Đã đặt")}
      </span>
    );
  } else if (m.order?.cancelled) pill = <span className="pill pill-off">{t("Đã hủy")}</span>;
  else pill = <span className="pill pill-todo">{t("Chưa đặt")}</span>;

  return (
    <AnimatedCard
      as="section"
      className={`card p-4 ${m.locked ? "bg-soft" : ""} ${focus ? "border-ink shadow-[inset_0_0_0_1px_var(--color-ink)]" : ""}`}
      innerClassName="flex flex-col gap-2.5"
      aria-label={title}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        {pill}
      </div>
      {!m.dishes.length && !o ? (
        <p className="meta">{t("Bếp chưa đăng thực đơn bữa này")}</p>
      ) : o ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`min-w-0 text-base font-semibold [overflow-wrap:anywhere] ${m.locked ? "text-muted" : ""}`}>{o.patient?.name}</span>
            {o.patient?.choices.map((c) => <span key={c} className="pill bg-soft text-ink">{tr(locale, TRAY_CHOICE_LABEL[c] ?? c)}</span>)}
            {o.patient?.tags.map((t) => <RestrictionPill key={t} label={tagLabel.get(t) ?? t} />)}
          </div>
          {o.guests.length > 0 && (
            <p className="meta">
              {t("Khách")}: {o.guests.map((g) => `${g.name} × ${g.quantity}`).join(", ")} · <span className="num">{vnd(o.guestTotal, locale)}</span>
            </p>
          )}
          {o.needsReview && !m.locked && <p className="text-sm text-warn">{t("Bếp vừa đổi thực đơn hoặc chế độ ăn vừa đổi. Chọn lại món giúp bếp nhé.")}</p>}
        </>
      ) : m.locked ? (
        <p className="meta">{t("Không đặt bữa này")}</p>
      ) : m.order?.cancelled ? (
        <p className="meta">{t("Đã hủy, không tính phí")}</p>
      ) : null}

      {m.locked ? (
        o &&
        !served && (
          <details className="more -mb-2">
            <summary>{t("Cần đổi sau giờ chốt?")}</summary>
            <div className="body">{t("Báo điều dưỡng khoa. Điều dưỡng sửa giúp và ghi lý do cho bếp.")}</div>
          </details>
        )
      ) : m.dishes.length > 0 && o ? (
        <div className="flex items-center justify-between gap-3">
          <span className="num flex items-center gap-1.5 text-sm text-muted">
            <Icon name="clock" size={18} />
            {t("Sửa đến {at}", { at: cutoffLabel(m.cutoffAt) })}
          </span>
          <Link href={href} className={`btn ${o.needsReview ? "btn-pri" : "btn-ghost"} min-h-12`}>
            {o.needsReview ? t("Chọn lại") : t("Sửa")}
          </Link>
        </div>
      ) : m.dishes.length > 0 ? (
        <>
          <span className="num flex items-center gap-1.5 text-sm text-muted">
            <Icon name="clock" size={18} />
            {t("Chốt {at}", { at: cutoffLabel(m.cutoffAt) })}
          </span>
          <Link href={href} className={`btn ${focus ? "btn-pri" : "btn-ghost"} w-full`}>
            {m.order?.cancelled ? t("Đặt lại {meal}", { meal: title.toLowerCase() }) : t("Đặt {meal}", { meal: title.toLowerCase() })}
          </Link>
          {copy && (
            <ActionForm action={copyAction} notice="page">
              <input type="hidden" name="date" value={date} />
              <input type="hidden" name="meal" value={m.meal} />
              <SubmitButton variant="secondary" pendingText={t("Đang đặt…")} className="min-h-12 w-full">
                <Icon name="refresh" size={20} />
                <span className="min-w-0 truncate">{t("Giống hôm nay: {dish}", { dish: copy })}</span>
              </SubmitButton>
            </ActionForm>
          )}
        </>
      ) : null}
    </AnimatedCard>
  );
}
