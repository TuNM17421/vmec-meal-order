import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Đăng nhập · Suất ăn nội trú" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 flex-col">
      <div className="flex flex-1 items-center justify-center p-6">
        <LoginForm />
      </div>
      <p className="meta pb-5 text-center">Chỉ dùng trên mạng nội bộ bệnh viện</p>
    </main>
  );
}
