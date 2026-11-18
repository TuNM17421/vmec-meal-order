import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { patientDay, patientDays, type PatientMeal } from "@/server/patient";
import { requirePatient } from "@/server/patient-session";
import { labelDay, vnToday } from "@/server/time";
import { isServed } from "@/server/feedback";
import { ActionForm, NoticeArea, SubmitButton } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { cancelMealsAction, undoCancelAction } from "../actions";
import { PatientHeader, PatientShell, cutoffLabel, vnd } from "../ui";
import { useExtracted } from "next-intl";
import { getExtracted, getLocale } from "next-intl/server";
import { useMealText } from "@/app/[lang]/_components/meal-text";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Hủy bữa · Suất ăn tại phòng") };
}

/**
 * BN06: người bệnh sắp ra viện tự hủy các bữa chưa chốt. Ra viện không tự hủy phiếu,
 * nên bữa nào không hủy vẫn nấu và tính phí. Bữa đã chốt chỉ xem, hủy xong còn hoàn tác được tới giờ chốt.
 */
export default function CancelPage({ params }: PageProps<"/[lang]/phong/[ma]/huy">) {
  return (
    <PatientShell>
      <NoticeArea>
        <Suspense fallback={<div className="p-5"><CardSkeleton rows={4} /></div>}>
          <Cancel params={params} />
        </Suspense>
      </NoticeArea>
    </PatientShell>
  );
}

async function Cancel({ params }: Pick<PageProps<"/[lang]/phong/[ma]/huy">, "params">) {
  await connection();
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const { ma } = await params;
  const patient = await requirePatient(ma);
  const today = vnToday();
  const days = (await patientDays(db)).filter((d) => d.hasMenu);
  const all = await Promise.all(
    days.map(async (d) => ({
      date: d.date,
      meals: (await patientDay(db, { admissionId: patient.admissionId, dietCode: patient.dietCode, date: d.date })).filter((m) => m.order),
    })),
  );
  const withOrders = all.filter((d) => d.meals.length);
  const open = withOrders.flatMap((d) => d.meals.filter((m) => !m.locked && !m.order!.cancelled));
  const dayName = (date: string) => (date === today ? t("Hôm nay") : labelDay(date, locale));
  // Bữa còn hủy được (gồm bữa vừa hủy, còn hoàn tác) lên đầu; bữa đã chốt gom vào một khối thu gọn.
  const openDays = withOrders.map((d) => ({ ...d, meals: d.meals.filter((m) => !m.locked) })).filter((d) => d.meals.length);
  const lockedDays = withOrders.map((d) => ({ ...d, meals: d.meals.filter((m) => m.locked) })).filter((d) => d.meals.length);
  const lockedCount = lockedDays.reduce((n, d) => n + d.meals.filter((m) => !m.order!.cancelled).length, 0);
  // Phí suất khách: những bữa không hủy và có suất khách.
  const billed = withOrders.flatMap((d) => d.meals.filter((m) => !m.order!.cancelled && m.order!.guestTotal > 0).map((m) => ({ ...m, date: d.date })));
  const total = billed.reduce((s, m) => s + m.order!.guestTotal, 0);
  const billedText = billed.map((m) => (m.date === today ? t("{meal} hôm nay", { meal: mt.name(m.meal) }) : `${mt.name(m.meal)} ${m.date.slice(8, 10)}/${m.date.slice(5, 7)}`)).join(", ");
  const cancelAction = cancelMealsAction.bind(null, ma);
  const undoAction = undoCancelAction.bind(null, ma);
  const recent = withOrders.flatMap((d) => d.meals).find((m) => m.order!.cancelled && !m.locked);

  return (
    <>
      <PatientHeader title={t("Hủy bữa khi ra viện")} patient={patient} back={`/phong/${ma}`} />
      <main className="flex flex-1 flex-col gap-3.5 px-5 py-4">
        {open.length > 0 ? (
          <ActionForm
            action={cancelAction}
            notice="page"
            className="alert-danger flex-col gap-2.5"
            confirm={{
              title: t("Hủy {n, plural, other {# bữa}} chưa chốt?", { n: open.length }),
              body: <span className="text-base">{t("Bếp sẽ không nấu các bữa này. Hoàn tác được trước giờ chốt của từng bữa.")}</span>,
              confirmLabel: t("Hủy các bữa"),
              note: t("Bếp nhận ngay."),
              sheet: true,
            }}
          >
            {open.map((m) => (
              <input key={m.order!.orderId} type="hidden" name="orderId" value={m.order!.orderId} />
            ))}
            <div className="flex items-start gap-2.5">
              <Icon name="warn" />
              <div className="flex flex-col gap-1">
                <p className="text-base font-semibold">{t("Sắp ra viện? Tự hủy bữa chưa chốt")}</p>
                <p className="text-sm">{t("Ra viện không tự hủy bữa. Không hủy vẫn nấu và tính phí.")}</p>
              </div>
            </div>
            <SubmitButton variant="danger" pendingText={t("Đang hủy…")} className="min-h-14 w-full">
              {t("Hủy mọi bữa chưa chốt ({n, number})", { n: open.length })}
            </SubmitButton>
          </ActionForm>
        ) : (
          <p className="note flex items-center gap-2.5 text-[15px]">
            <Icon name="check" />
            {recent ? <b>{t("Đã hủy, bếp đã nhận")}</b> : t("Không còn bữa nào hủy được")}
          </p>
        )}

        {openDays.map((d) => (
          <section key={d.date} className="flex flex-col gap-2.5" aria-label={labelDay(d.date, locale)}>
            <h2 className="meta px-1 font-semibold">{dayName(d.date)}</h2>
            {d.meals.map((m) => (
              <MealRow key={m.meal} m={m} date={d.date} cancelAction={cancelAction} undoAction={undoAction} />
            ))}
          </section>
        ))}
        {lockedDays.length > 0 && (
          <details className="more card px-4 py-1">
            <summary className="justify-between gap-2">
              <span>{t("Bữa đã chốt ({n, number}), vẫn tính phí", { n: lockedCount })}</span>
              <Icon name="down" size={20} />
            </summary>
            <div className="body flex flex-col gap-2.5 pb-3">
              {lockedDays.map((d) => (
                <section key={d.date} className="flex flex-col gap-2.5" aria-label={labelDay(d.date, locale)}>
                  <h3 className="meta px-1 font-semibold">{dayName(d.date)}</h3>
                  {d.meals.map((m) => (
                    <MealRow key={m.meal} m={m} date={d.date} cancelAction={cancelAction} undoAction={undoAction} />
                  ))}
                </section>
              ))}
            </div>
          </details>
        )}
        {!withOrders.length && <p className="meta">{t("Chưa đặt bữa nào từ hôm nay.")}</p>}
      </main>
      <footer className="flex flex-none flex-col gap-0.5 bg-surface px-5 py-3.5 shadow-[0_-2px_8px_rgba(28,42,56,.06)]">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-muted">{t("Suất khách cộng viện phí")}</span>
          <span className="num text-lg font-semibold">{vnd(total, locale)}</span>
        </div>
        <span className="meta num">{billed.length ? t("Của bữa {meals}", { meals: billedText }) : t("Không bữa nào có suất khách")}</span>
      </footer>
    </>
  );
}

function MealRow({
  m,
  date,
  cancelAction,
  undoAction,
}: {
  m: PatientMeal;
  date: string;
  cancelAction: Parameters<typeof ActionForm>[0]["action"];
  undoAction: Parameters<typeof ActionForm>[0]["action"];
}) {
  const t = useExtracted();
  const mt = useMealText();
  const o = m.order!;
  const title = mt.title(m.meal);
  const served = isServed(date, m.meal, new Date());
  const text = [o.patient?.name, o.guests.length ? `${t("Khách")}: ${o.guests.map((g) => `${g.name} × ${g.quantity}`).join(", ")}` : ""].filter(Boolean).join(" · ");
  if (m.locked) {
    return (
      <div className={`card flex flex-col gap-2 p-4 ${o.cancelled ? "border-dashed" : "bg-soft"}`}>
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">{title}</h3>
          <span className="pill pill-lock gap-1">
            <Icon name={served ? "check" : "lock"} size={16} />
            {served ? t("Đã phát") : t("Đã chốt {at}", { at: cutoffLabel(m.cutoffAt) })}
          </span>
        </div>
        <p className={`text-base ${o.cancelled ? "text-muted line-through" : "font-semibold"}`}>{text}</p>
        <p className="meta">{o.cancelled ? t("Đã hủy · không tính phí") : o.guests.length ? t("Vẫn tính phí suất khách") : t("Bếp đang chuẩn bị")}</p>
        {!o.cancelled && !served && (
          <details className="more -mb-2">
            <summary>{t("Cần đổi sau giờ chốt?")}</summary>
            <div className="body">{t("Báo điều dưỡng khoa.")}</div>
          </details>
        )}
      </div>
    );
  }
  if (o.cancelled) {
    return (
      <div className="card flex flex-col gap-2 border-dashed p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-muted">{title}</h3>
          <span className="pill pill-off">{t("Đã hủy")}</span>
        </div>
        <p className="truncate text-base text-muted line-through">{text}</p>
        <p className="meta">{t("Không tính phí · hoàn tác được đến {at}", { at: cutoffLabel(m.cutoffAt) })}</p>
        <ActionForm action={undoAction} notice="page">
          <input type="hidden" name="orderId" value={o.orderId} />
          <button type="submit" className="min-h-11 text-[15px] font-semibold text-primary">
            {t("Hoàn tác")}
          </button>
        </ActionForm>
      </div>
    );
  }
  return (
    <div className="card flex flex-col gap-2 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">{title}</h3>
        <span className="pill pill-todo">{t("Chưa chốt")}</span>
      </div>
      <p className="truncate text-base">{text}</p>
      <span className="num flex items-center gap-1.5 text-sm text-muted">
        <Icon name="clock" size={18} />
        {t("Hủy được đến {at}", { at: cutoffLabel(m.cutoffAt) })}
      </span>
      <ActionForm
        action={cancelAction}
        notice="page"
        confirm={{
          title: t("Hủy {meal}?", { meal: title.toLowerCase() }),
          body: <span className="text-base">{text}</span>,
          confirmLabel: t("Hủy {meal}", { meal: title.toLowerCase() }),
          note: t("Bếp nhận ngay. Hoàn tác được đến {at}.", { at: cutoffLabel(m.cutoffAt) }),
          sheet: true,
        }}
      >
        <input type="hidden" name="orderId" value={o.orderId} />
        <button
          type="submit"
          className="flex min-h-14 w-full items-center justify-center rounded-[14px] border-2 border-danger bg-surface text-base font-semibold text-danger"
        >
          {t("Hủy {meal}", { meal: title.toLowerCase() })}
        </button>
      </ActionForm>
    </div>
  );
}
