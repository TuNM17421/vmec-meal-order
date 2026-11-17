import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { BUG_TYPES, SURVEYS } from "@/server/app-feedback";
import { requirePatient } from "@/server/patient-session";
import { ActionForm, NoticeArea, SubmitButton } from "@/app/_components/action-form";
import { BugFields, SurveyFields } from "@/app/_components/app-feedback";
import { CardSkeleton } from "@/app/_components/states";
import { patientBugAction, patientSurveyAction } from "../actions";
import { PatientHeader, PatientShell } from "../ui";

export const metadata: Metadata = { title: "Góp ý về app" };

/** Người bệnh, người nhà: góp ý về app (?loai=khao-sat, mặc định) hoặc báo lỗi (?loai=loi). */
export default function AppFeedbackPage({ params, searchParams }: PageProps<"/phong/[ma]/gop-y">) {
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

async function Body({ params, searchParams }: Pick<PageProps<"/phong/[ma]/gop-y">, "params" | "searchParams">) {
  await connection();
  const { ma } = await params;
  const patient = await requirePatient(ma);
  const bug = (await searchParams).loai === "loi";
  const base = `/phong/${ma}`;
  return (
    <>
      <PatientHeader title={bug ? "Báo sự cố" : "Góp ý về app"} patient={patient} back={base} backIcon="close" />
      <main className="flex flex-1 flex-col gap-4 px-5 pt-3.5 pb-6">
        <p className="text-base text-muted">
          {bug ? "Trang đặt món chạy không đúng? Cho chúng tôi biết để sửa sớm." : "Dành 30 giây cho biết đặt món trên điện thoại có dễ không."}
        </p>
        <ActionForm action={(bug ? patientBugAction : patientSurveyAction).bind(null, ma)} notice="page" className="flex flex-col gap-5">
          {bug ? <BugFields types={BUG_TYPES} /> : <SurveyFields survey={SURVEYS.PATIENT} />}
          <SubmitButton pendingText="Đang gửi…" className="min-h-14 w-full">
            {bug ? "Gửi báo sự cố" : "Gửi góp ý"}
          </SubmitButton>
        </ActionForm>
        <p className="meta text-center">Cần đổi món gấp hoặc không đặt được bữa sắp chốt? Báo điều dưỡng khoa.</p>
        <Link href={bug ? `${base}/gop-y` : `${base}/gop-y?loai=loi`} className="mx-auto min-h-11 content-center text-[15px] font-semibold text-primary">
          {bug ? "Góp ý về app" : "Gặp sự cố? Báo lỗi"}
        </Link>
      </main>
    </>
  );
}
