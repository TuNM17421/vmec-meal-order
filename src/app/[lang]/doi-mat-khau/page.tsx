import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { PASSWORD_MIN } from "@/server/auth";
import { requireStaff } from "@/server/session";
import { StaffFrame } from "@/app/[lang]/_components/side-nav";
import { StaffBar, StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { PasswordForm } from "./password-form";
import { getExtracted } from "next-intl/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Đổi mật khẩu · Suất ăn nội trú") };
}

/** Nhân viên tự đổi mật khẩu, mở từ menu avatar ở thanh trên. */
export default async function ChangePasswordPage() {
  const t = await getExtracted();
  return (
    <StaffFrame>
      <Suspense fallback={<StaffBarSkeleton />}>
        <StaffBar title={t("Đổi mật khẩu")} />
      </Suspense>
      <main className="flex flex-1 justify-center px-4 py-8">
        <Suspense fallback={<CardSkeleton rows={3} />}>
          <Form />
        </Suspense>
      </main>
    </StaffFrame>
  );
}

async function Form() {
  await connection();
  const me = await requireStaff();
  return (
    <PasswordForm username={me.username} min={PASSWORD_MIN} forced={me.mustChangePassword} />
  );
}
