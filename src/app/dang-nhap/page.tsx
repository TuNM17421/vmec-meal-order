import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { login } from "./actions";

export const metadata: Metadata = { title: "Đăng nhập · Đặt suất ăn" };

const input =
  "mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900";

export default function LoginPage() {
  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">Đăng nhập nhân viên</h1>
      <p className="mt-2 text-sm text-zinc-500">Bếp, điều dưỡng, phục vụ phòng.</p>
      <ActionForm action={login} className="mt-6 flex flex-col gap-4">
        <label className="text-sm font-medium">
          Tên đăng nhập
          <input name="username" autoComplete="username" autoCapitalize="none" required className={input} />
        </label>
        <label className="text-sm font-medium">
          Mật khẩu
          <input name="password" type="password" autoComplete="current-password" required className={input} />
        </label>
        <SubmitButton pendingText="Đang đăng nhập…">Đăng nhập</SubmitButton>
      </ActionForm>
    </main>
  );
}
