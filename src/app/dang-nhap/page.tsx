import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { getSetting } from "@/server/settings";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Đăng nhập · Suất ăn nội trú" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 flex-col">
      <div className="flex flex-1 items-center justify-center p-6">
        <Suspense fallback={<div className="card h-[460px] w-[440px] max-w-full" />}>
          <Login />
        </Suspense>
      </div>
      <p className="meta pb-5 text-center">Chỉ dùng trên mạng nội bộ bệnh viện</p>
    </main>
  );
}

async function Login() {
  await connection();
  return <LoginForm contact={await getSetting(db, "passwordContact")} />;
}
