import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { COMMENT_MAX, RATING_TAGS, rateableMeals } from "@/server/feedback";
import { requirePatient } from "@/server/patient-session";
import { vnToday } from "@/server/time";
import { ActionForm, NoticeArea, SubmitButton } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { rateMealAction } from "../actions";
import { PatientHeader, PatientShell, StatusScreen } from "../ui";
import type { Meal } from "@prisma/client";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";
import { getMealText } from "@/app/[lang]/_components/meal-text-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Đánh giá bữa ăn") };
}

/** BN08: người bệnh hoặc người nhà đánh giá bữa vừa ăn (sao, nhận xét nhanh, góp ý). */
export default function RatePage({ params, searchParams }: PageProps<"/[lang]/rooms/[code]/ratings">) {
  return (
    <PatientShell>
      <NoticeArea>
        <Suspense fallback={<div className="p-5"><CardSkeleton rows={3} /></div>}>
          <Rate params={params} searchParams={searchParams} />
        </Suspense>
      </NoticeArea>
    </PatientShell>
  );
}


async function Rate({ params, searchParams }: Pick<PageProps<"/[lang]/rooms/[code]/ratings">, "params" | "searchParams">) {
  await connection();
  const t = await getExtracted();
  const locale = await getLocale();
  const mt = await getMealText();
  const STAR_TEXT = ["", t("Không ngon"), t("Chưa ngon"), t("Bình thường"), t("Ngon"), t("Rất ngon")];
  const { code: ma } = await params;
  const patient = await requirePatient(ma);
  const sp = await searchParams;
  const base = `/rooms/${ma}`;
  const meals = await rateableMeals(db, { admissionId: patient.admissionId });
  const today = vnToday();
  const when = (date: string, meal: Meal) =>
    date === today ? t("{meal} hôm nay", { meal: mt.name(meal) }) : t("{meal} hôm qua", { meal: mt.name(meal) });

  if (sp.done === "1") {
    const next = meals.find((m) => !m.rating);
    return (
      <>
        <PatientHeader title={t("Đánh giá bữa ăn")} patient={patient} back={base} backIcon="close" />
        <StatusScreen
          icon="check"
          tone="ok"
          title={t("Cảm ơn bạn")}
          footer={
            <>
              {next && (
                <Link href={`${base}/ratings?orderId=${next.orderId}`} className="btn btn-ghost min-h-14 w-full no-underline">
                  {t("Đánh giá bữa {meal}", { meal: when(next.date, next.meal).toLowerCase() })}
                </Link>
              )}
              <Link href={base} className="btn btn-pri min-h-14 w-full no-underline">
                {t("Về trang suất ăn")}
              </Link>
            </>
          }
        >
          <p className="text-base text-muted">{t("Bếp trưởng xem đánh giá mỗi tuần để đổi món cho hợp khẩu vị.")}</p>
        </StatusScreen>
      </>
    );
  }

  if (!meals.length) {
    return (
      <>
        <PatientHeader title={t("Đánh giá bữa ăn")} patient={patient} back={base} />
        <StatusScreen icon="bed" title={t("Chưa có bữa để đánh giá")}>
          <p className="text-base text-muted">{t("Bạn đánh giá được các bữa đã phát của hôm nay và hôm qua.")}</p>
        </StatusScreen>
      </>
    );
  }

  const pick = meals.find((m) => String(m.orderId) === sp.orderId) ?? meals.find((m) => !m.rating) ?? meals[0];
  const r = pick.rating;
  return (
    <>
      <PatientHeader title={t("Đánh giá bữa ăn")} patient={patient} back={base} />
      <main className="flex flex-1 flex-col gap-4 px-5 pt-3.5 pb-4">
        {meals.length > 1 && (
          // Dải bữa cuộn ngang: mờ dần ở mép phải để thấy còn bữa phía sau.
          <nav
            aria-label={t("Chọn bữa")}
            className="-mr-5 flex gap-2 overflow-x-auto pr-10 pb-1 [mask-image:linear-gradient(to_right,#000_calc(100%-48px),transparent)]"
          >
            {meals.map((m) => (
              <Link
                key={m.orderId}
                href={`${base}/ratings?orderId=${m.orderId}`}
                aria-current={m === pick ? "page" : undefined}
                className={`chip min-h-11 flex-none no-underline ${m === pick ? "on" : ""}`}
              >
                {when(m.date, m.meal)}
                {m.rating && <Icon name="check" size={16} />}
              </Link>
            ))}
          </nav>
        )}
        <ActionForm key={pick.orderId} action={rateMealAction.bind(null, ma)} notice="page" className="flex flex-col gap-4">
          <input type="hidden" name="orderId" value={pick.orderId} />
          <div className="card flex flex-col items-center gap-1 p-5 text-center">
            <span className="meta">{when(pick.date, pick.meal)}</span>
            <b className="text-xl">{pick.dish}</b>
            <fieldset className="mt-3 flex flex-col items-center gap-2">
              <legend className="sr-only">{t("Số sao")}</legend>
              <div className="stars flex flex-row-reverse gap-1">
                {[5, 4, 3, 2, 1].map((s) => (
                  <label key={s} className="cursor-pointer" title={STAR_TEXT[s]}>
                    <input type="radio" name="stars" value={s} defaultChecked={r?.stars === s} required className="peer sr-only" />
                    <span aria-hidden className="block px-1 text-4xl leading-none">★</span>
                    <span className="sr-only">{t("{n, plural, other {# sao}}", { n: s })}, {STAR_TEXT[s]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-base font-semibold">{t("Nhận xét nhanh")}</legend>
            <div className="flex flex-wrap gap-2">
              {RATING_TAGS.map((g) => (
                <label key={g.code} className={`chip min-h-11 ${g.good ? "" : "chip-danger"}`}>
                  <input type="checkbox" name="tag" value={g.code} defaultChecked={r?.tags.includes(g.code)} className="sr-only" />
                  {tr(locale, g.label)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1.5">
            <span className="text-base font-semibold">{t("Góp ý cho bếp (không bắt buộc)")}</span>
            <textarea
              name="comment"
              rows={3}
              maxLength={COMMENT_MAX}
              defaultValue={r?.comment ?? ""}
              placeholder={t("Ví dụ: cháo hơi mặn, muốn thêm rau")}
              className="inp min-h-24 py-3"
            />
            <span className="meta">{t("Không ghi họ tên, số điện thoại hay bệnh của người bệnh.")}</span>
          </label>
          <SubmitButton pendingText={t("Đang gửi…")} className="min-h-14 w-full">
            {r ? t("Sửa đánh giá") : t("Gửi đánh giá")}
          </SubmitButton>
        </ActionForm>
      </main>
    </>
  );
}
