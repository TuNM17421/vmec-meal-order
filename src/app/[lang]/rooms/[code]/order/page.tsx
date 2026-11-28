import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { PATIENT_DAYS_AHEAD, patientDay } from "@/server/patient";
import { requirePatient } from "@/server/patient-session";
import { photoUrl } from "@/server/photos";
import { TRAY_CHOICES, isTrayMeal } from "@/server/options";
import { vnToday, addDays } from "@/server/time";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { PatientHeader, PatientShell, cutoffLabel } from "../ui";
import { MealForm } from "./meal-form";
import { getExtracted } from "next-intl/server";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Chọn món · Suất ăn tại phòng") };
}

/** BN03 chọn món một bữa (kèm BN03b xác nhận trên 10 suất khách, BN05 xung đột). */
export default function ChoosePage({ params, searchParams }: PageProps<"/[lang]/rooms/[code]/order">) {
  return (
    <PatientShell>
      <Suspense fallback={<div className="flex flex-col gap-3 p-5"><CardSkeleton rows={4} /></div>}>
        <Choose params={params} searchParams={searchParams} />
      </Suspense>
    </PatientShell>
  );
}

async function Choose({ params, searchParams }: Pick<PageProps<"/[lang]/rooms/[code]/order">, "params" | "searchParams">) {
  await connection();
  const t = await getExtracted();
  const mt = await getMealText();
  const { code: ma } = await params;
  const patient = await requirePatient(ma);
  const sp = await searchParams;
  const today = vnToday();
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date >= today && sp.date <= addDays(today, PATIENT_DAYS_AHEAD - 1) ? sp.date : today;
  const base = `/rooms/${ma}`;
  const [meals, tags] = await Promise.all([
    patientDay(db, { admissionId: patient.admissionId, dietCode: patient.dietCode, date }),
    db.restrictionTag.findMany({ orderBy: { label: "asc" } }),
  ]);
  const m = meals.find((x) => x.meal === sp.meal) ?? meals.find((x) => !x.locked) ?? meals[0];
  const dm = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  const title = `${mt.title(m.meal)} · ${dm}`;

  if (m.locked || !m.dishes.length) {
    return (
      <>
        <PatientHeader title={title} patient={patient} back={`${base}?date=${date}`} />
        <main className="flex flex-1 flex-col gap-4 p-5">
          <p className="note">
            {m.locked ? t("Bữa này đã qua giờ chốt, bếp đang chuẩn bị. Cần đổi thì báo điều dưỡng khoa.") : t("Bếp chưa đăng thực đơn bữa này.")}
          </p>
          <Link href={`${base}?date=${date}`} className="btn btn-ghost w-full">
            {t("Xem cả ngày")}
          </Link>
        </main>
      </>
    );
  }

  const o = m.order;
  // Phiếu cũ chọn món nay không còn trong thực đơn (bếp rút món) hoặc không hợp chế độ ăn: bỏ chọn để chọn lại.
  const keep = o?.patient && m.dishes.some((d) => d.dishId === o.patient!.dishId && !d.unfit) ? o.patient.dishId : 0;
  const onMenu = new Set(m.guestDishes.map((d) => d.dishId));
  const withPhoto = <T extends { dishId: number; photoVersion: number | null }>(d: T) => ({ ...d, photo: photoUrl({ id: d.dishId, photoVersion: d.photoVersion }, 160) });
  return (
    // key theo ngày + bữa: Next giữ lại trang cũ khi chỉ đổi ?ngay/?bua, nên không có key thì form giữ món của bữa trước.
    <MealForm
      key={`${date}-${m.meal}`}
      qrToken={ma}
      date={date}
      meal={m.meal}
      header={{ title, back: `${base}?date=${date}` }}
      patient={patient}
      cutoff={cutoffLabel(m.cutoffAt)}
      dietName={patient.dietName}
      dishes={m.dishes.map(withPhoto)}
      guestDishes={m.guestDishes.map(withPhoto)}
      guestPrice={m.guestPrice}
      trayChoices={isTrayMeal(m.meal) ? TRAY_CHOICES.map((c) => ({ ...c })) : []}
      tags={tags.filter((g) => g.active && g.patientSelectable).map((g) => ({ code: g.code, label: g.label }))}
      nurseTags={tags.filter((g) => patient.restrictions.includes(g.code)).map((g) => ({ code: g.code, label: g.label }))}
      needsReview={!!o?.needsReview && !o.cancelled}
      initial={{
        version: o?.version ?? null,
        patientDishId: keep,
        tags: o?.patient?.tags ?? patient.restrictions,
        choices: o?.patient?.choices ?? [],
        note: o?.patient?.note ?? "",
        guests: Object.fromEntries((o?.guests ?? []).filter((g) => onMenu.has(g.dishId)).map((g) => [g.dishId, g.quantity])),
      }}
    />
  );
}
