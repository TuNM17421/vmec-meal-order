import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { BUG_TYPES, SURVEYS } from "@/server/app-feedback";
import { requirePatient } from "@/server/patient-session";
import { ActionForm, NoticeArea, SubmitButton } from "@/app/[lang]/_components/action-form";
import { BugFields, SurveyFields } from "@/app/[lang]/_components/app-feedback";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { patientBugAction, patientSurveyAction } from "../actions";
import { PatientHeader, PatientShell } from "../ui";
import { getExtracted } from "next-intl/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Góp ý về app") };
}

/** Người bệnh, người nhà: góp ý về app (?type=survey, mặc định) hoặc báo lỗi (?type=bug). */
export default function AppFeedbackPage({ params, searchParams }: PageProps<"/[lang]/rooms/[code]/feedback">) {
  return (
    <PatientShell>
      <NoticeArea>
        <Suspense
          fallback={
            <div className="p-5">
              <CardSkeleton rows={3} />
            </div>
          }
        >
          <Body params={params} searchParams={searchParams} />
        </Suspense>
      </NoticeArea>
    </PatientShell>
  );
}

async function Body({ params, searchParams }: Pick<PageProps<"/[lang]/rooms/[code]/feedback">, "params" | "searchParams">) {
  await connection();
  const t = await getExtracted();
  const { code: ma } = await params;
  const patient = await requirePatient(ma);
  const bug = (await searchParams).type === "bug";
  const base = `/rooms/${ma}`;
  return (
    <>
      <PatientHeader title={bug ? t("Báo sự cố") : t("Góp ý về app")} patient={patient} back={base} backIcon="close" />
      <main className="flex flex-1 flex-col gap-4 px-5 pt-3.5 pb-6">
        <p className="text-base text-muted">
          {bug ? t("Trang đặt món chạy không đúng? Cho chúng tôi biết để sửa sớm.") : t("Dành 30 giây cho biết đặt món trên điện thoại có dễ không.")}
        </p>
        <ActionForm action={(bug ? patientBugAction : patientSurveyAction).bind(null, ma)} notice="page" className="flex flex-col gap-5">
          {bug ? <BugFields types={BUG_TYPES} /> : <SurveyFields survey={SURVEYS.PATIENT} />}
          <SubmitButton pendingText={t("Đang gửi…")} className="min-h-14 w-full">
            {bug ? t("Gửi báo sự cố") : t("Gửi góp ý")}
          </SubmitButton>
        </ActionForm>
        <p className="meta text-center">{t("Cần đổi món gấp hoặc không đặt được bữa sắp chốt? Báo điều dưỡng khoa.")}</p>
        <Link href={bug ? `${base}/feedback` : `${base}/feedback?type=bug`} className="mx-auto min-h-11 content-center text-base font-semibold text-primary">
          {bug ? t("Góp ý về app") : t("Gặp sự cố? Báo lỗi")}
        </Link>
      </main>
    </>
  );
}
