import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { patientDay } from "@/server/patient";
import { TRAY_CHOICE_LABEL } from "@/server/options";
import { requirePatient } from "@/server/patient-session";
import { vnToday } from "@/server/time";
import { Icon } from "@/app/_components/icons";
import { RestrictionPill } from "@/app/_components/diet";
import { CardSkeleton } from "@/app/_components/states";
import { PatientHeader, PatientShell, cutoffLabel, vnd } from "../ui";

export const metadata: Metadata = { title: "Đã lưu · Suất ăn tại phòng" };

/** BN04: đã lưu phiếu, tóm tắt và lối đặt tiếp bữa sau. */
export default function SavedPage({ params, searchParams }: PageProps<"/phong/[ma]/da-luu">) {
  return (
    <PatientShell>
      <Suspense fallback={<div className="p-5"><CardSkeleton rows={3} /></div>}>
        <Saved params={params} searchParams={searchParams} />
      </Suspense>
    </PatientShell>
  );
}

async function Saved({ params, searchParams }: Pick<PageProps<"/phong/[ma]/da-luu">, "params" | "searchParams">) {
  await connection();
  const { ma } = await params;
  const patient = await requirePatient(ma);
  const sp = await searchParams;
  const date = typeof sp.ngay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.ngay) ? sp.ngay : vnToday();
  const base = `/phong/${ma}`;
  const [meals, tags] = await Promise.all([
    patientDay(db, { admissionId: patient.admissionId, dietCode: patient.dietCode, date }),
    db.restrictionTag.findMany(),
  ]);
  const tagLabel = new Map(tags.map((t) => [t.code, t.label]));
  const m = meals.find((x) => x.meal === sp.bua);
  const o = m?.order;
  if (!m || !o || o.cancelled || !o.patient) {
    return (
      <>
        <PatientHeader title="Suất ăn của bạn" patient={patient} back={base} />
        <main className="p-5">
          <Link href={`${base}?ngay=${date}`} className="btn btn-ghost w-full">Xem cả ngày</Link>
        </main>
      </>
    );
  }
  const lower = `bữa ${m.label.toLowerCase()}`;
  const dm = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  const next = meals.find((x) => x.meal !== m.meal && !x.locked && x.dishes.length && (!x.order || x.order.cancelled) && x.cutoffAt > m.cutoffAt)
    ?? meals.find((x) => x.meal !== m.meal && !x.locked && x.dishes.length && (!x.order || x.order.cancelled));

  return (
    <>
      <PatientHeader title={`Bữa ${m.label.toLowerCase()} · ${dm}`} patient={patient} back={`${base}?ngay=${date}`} backIcon="close" />
      <main className="flex flex-1 flex-col gap-5 px-5 pt-7 pb-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <span aria-hidden className="flex size-[72px] items-center justify-center rounded-full bg-primary text-white">
            <Icon name="check" size={40} />
          </span>
          <h1 className="text-2xl font-semibold">Đã lưu phiếu {lower}</h1>
          <span className="num flex items-center gap-1.5 text-[15px] text-muted">
            <Icon name="clock" size={18} />
            Sửa được đến {cutoffLabel(m.cutoffAt)}
          </span>
        </div>

        <div className="card flex flex-col gap-3 p-4">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold">Phiếu {lower}</span>
            <span className="meta num">#{o.orderId}</span>
          </div>
          <div className="flex flex-col gap-1 border-b border-line pb-3">
            <span className="meta">Bệnh nhân</span>
            <span className="text-base font-semibold">{o.patient.name}</span>
            {o.patient.choices.length > 0 && <span className="text-[15px]">Đổi trong suất cơm: {o.patient.choices.map((c) => TRAY_CHOICE_LABEL[c] ?? c).join(", ")}</span>}
            {o.patient.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {o.patient.tags.map((t) => <RestrictionPill key={t} label={tagLabel.get(t) ?? t} />)}
              </div>
            )}
            {o.patient.note && <span className="meta">Ghi chú: {o.patient.note}</span>}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="meta">Khách</span>
            {o.guests.length ? (
              o.guests.map((g) => (
                <div key={g.dishId} className="flex justify-between gap-3 text-base">
                  <span>{g.name} × {g.quantity}</span>
                  <span className="num">{vnd(g.price * g.quantity)}</span>
                </div>
              ))
            ) : (
              <span className="text-base text-muted">Không đặt suất khách</span>
            )}
          </div>
          <div className="flex justify-between border-t border-line pt-2.5">
            <span className="text-sm text-muted">Cộng vào viện phí</span>
            <span className="num text-lg font-semibold">{vnd(o.guestTotal)}</span>
          </div>
        </div>

        <details className="more">
          <summary>Nếu ra viện</summary>
          <div className="body">Tự hủy bữa chưa chốt ở mục Hủy bữa. Không hủy thì bếp vẫn nấu và tính phí.</div>
        </details>
      </main>
      <footer className="flex flex-none flex-col gap-2 bg-surface px-5 py-4 shadow-[0_-2px_8px_rgba(28,42,56,.06)]">
        {next && (
          <Link href={`${base}/chon?ngay=${date}&bua=${next.meal}`} className="btn btn-pri min-h-14 w-full">
            Đặt tiếp bữa {next.label.toLowerCase()}
          </Link>
        )}
        <Link href={`${base}?ngay=${date}`} className={`btn ${next ? "btn-ghost" : "btn-pri min-h-14"} w-full`}>
          Xem lại cả ngày
        </Link>
      </footer>
    </>
  );
}
