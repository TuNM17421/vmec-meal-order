import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { patientDay } from "@/server/patient";
import { TRAY_CHOICE_LABEL } from "@/server/options";
import { requirePatient } from "@/server/patient-session";
import { vnToday } from "@/server/time";
import { Icon } from "@/app/[lang]/_components/icons";
import { RestrictionPill } from "@/app/[lang]/_components/diet";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { PatientHeader, PatientShell, cutoffLabel, vnd } from "../../ui";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Đã lưu · Suất ăn tại phòng") };
}

/** BN04: đã lưu phiếu, tóm tắt và lối đặt tiếp bữa sau. */
export default function SavedPage({ params, searchParams }: PageProps<"/[lang]/rooms/[code]/order/confirmation">) {
  return (
    <PatientShell>
      <Suspense fallback={<div className="p-5"><CardSkeleton rows={3} /></div>}>
        <Saved params={params} searchParams={searchParams} />
      </Suspense>
    </PatientShell>
  );
}

async function Saved({ params, searchParams }: Pick<PageProps<"/[lang]/rooms/[code]/order/confirmation">, "params" | "searchParams">) {
  await connection();
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const { code: ma } = await params;
  const patient = await requirePatient(ma);
  const sp = await searchParams;
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : vnToday();
  const base = `/rooms/${ma}`;
  const [meals, tags] = await Promise.all([
    patientDay(db, { admissionId: patient.admissionId, dietCode: patient.dietCode, date }),
    db.restrictionTag.findMany(),
  ]);
  const tagLabel = new Map(tags.map((g) => [g.code, g.label]));
  const m = meals.find((x) => x.meal === sp.meal);
  const o = m?.order;
  if (!m || !o || o.cancelled || !o.patient) {
    return (
      <>
        <PatientHeader title={t("Suất ăn của bạn")} patient={patient} back={base} />
        <main className="p-5">
          <Link href={`${base}?date=${date}`} className="btn btn-ghost w-full">{t("Xem cả ngày")}</Link>
        </main>
      </>
    );
  }
  const lower = mt.title(m.meal).toLowerCase();
  const dm = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  const next = meals.find((x) => x.meal !== m.meal && !x.locked && x.dishes.length && (!x.order || x.order.cancelled) && x.cutoffAt > m.cutoffAt)
    ?? meals.find((x) => x.meal !== m.meal && !x.locked && x.dishes.length && (!x.order || x.order.cancelled));

  return (
    <>
      <PatientHeader title={`${mt.title(m.meal)} · ${dm}`} patient={patient} back={`${base}?date=${date}`} backIcon="close" />
      <main className="flex flex-1 flex-col gap-5 px-5 pt-7 pb-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <span aria-hidden className="flex size-[72px] items-center justify-center rounded-full bg-primary text-white">
            <Icon name="check" size={40} />
          </span>
          <h1 className="text-2xl font-semibold">{t("Đã lưu phiếu {meal}", { meal: lower })}</h1>
          <span className="num flex items-center gap-1.5 text-base text-muted">
            <Icon name="clock" size={18} />
            {t("Sửa được đến {at}", { at: cutoffLabel(m.cutoffAt) })}
          </span>
        </div>

        <div className="card flex flex-col gap-3 p-4">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold">{t("Phiếu {meal}", { meal: lower })}</span>
            <span className="meta num">#{o.orderId}</span>
          </div>
          <div className="flex flex-col gap-1 border-b border-line pb-3">
            <span className="meta">{t("Bệnh nhân")}</span>
            <span className="text-base font-semibold">{o.patient.name}</span>
            {o.patient.choices.length > 0 && <span className="text-base">{t("Đổi trong suất cơm")}: {o.patient.choices.map((c) => tr(locale, TRAY_CHOICE_LABEL[c] ?? c)).join(", ")}</span>}
            {o.patient.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {o.patient.tags.map((g) => <RestrictionPill key={g} label={tagLabel.get(g) ?? g} />)}
              </div>
            )}
            {o.patient.note && <span className="meta">{t("Ghi chú")}: {o.patient.note}</span>}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="meta">{t("Khách")}</span>
            {o.guests.length ? (
              o.guests.map((g) => (
                <div key={g.dishId} className="flex justify-between gap-3 text-base">
                  <span>{g.name} × {g.quantity}</span>
                  <span className="num">{vnd(g.price * g.quantity, locale)}</span>
                </div>
              ))
            ) : (
              <span className="text-base text-muted">{t("Không đặt suất khách")}</span>
            )}
          </div>
          <div className="flex justify-between border-t border-line pt-2.5">
            <span className="text-sm text-muted">{t("Cộng vào viện phí")}</span>
            <span className="num text-lg font-semibold">{vnd(o.guestTotal, locale)}</span>
          </div>
        </div>

        <details className="more">
          <summary>{t("Nếu ra viện")}</summary>
          <div className="body">{t("Tự hủy bữa chưa chốt ở mục Hủy bữa. Không hủy thì bếp vẫn nấu và tính phí.")}</div>
        </details>
      </main>
      <footer className="flex flex-none flex-col gap-2 bg-surface px-5 py-4 shadow-bar">
        {next && (
          <Link href={`${base}/order?date=${date}&meal=${next.meal}`} className="btn btn-pri min-h-14 w-full">
            {t("Đặt tiếp {meal}", { meal: mt.title(next.meal).toLowerCase() })}
          </Link>
        )}
        <Link href={`${base}?date=${date}`} className={`btn ${next ? "btn-ghost" : "btn-pri min-h-14"} w-full`}>
          {t("Xem lại cả ngày")}
        </Link>
      </footer>
    </>
  );
}
