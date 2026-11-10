import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { PASSWORD_MIN } from "@/server/auth";
import { requireStaff } from "@/server/session";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { StaffFrame } from "@/app/_components/side-nav";
import { StaffBar, StaffBarSkeleton } from "@/app/_components/staff-bar";
import { CardSkeleton } from "@/app/_components/states";
import { changePasswordAction } from "./actions";

export const metadata: Metadata = { title: "Đổi mật khẩu" };

/** Nhân viên tự đổi mật khẩu, mở từ menu avatar ở thanh trên. */
export default function ChangePasswordPage() {
  return (
    <StaffFrame>
      <Suspense fallback={<StaffBarSkeleton />}>
        <StaffBar title="Đổi mật khẩu" />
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
    <ActionForm action={changePasswordAction} className="card flex w-full max-w-[440px] flex-col gap-4 self-start p-6">
      <input type="text" name="username" value={me.username} autoComplete="username" readOnly hidden />
      <label className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold">Mật khẩu đang dùng</span>
        <input type="password" name="current" required autoComplete="current-password" className="inp" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold">Mật khẩu mới</span>
        <input type="password" name="next" required minLength={PASSWORD_MIN} maxLength={200} autoComplete="new-password" className="inp" />
        <span className="meta">Ít nhất {PASSWORD_MIN} ký tự, khác mật khẩu đang dùng</span>
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold">Nhập lại mật khẩu mới</span>
        <input type="password" name="confirm" required minLength={PASSWORD_MIN} maxLength={200} autoComplete="new-password" className="inp" />
      </label>
      <SubmitButton className="w-full">Đổi mật khẩu</SubmitButton>
      <p className="meta">Đổi xong, các máy khác đang đăng nhập bằng tài khoản này sẽ bị đăng xuất. Máy này vẫn giữ đăng nhập.</p>
    </ActionForm>
  );
}
