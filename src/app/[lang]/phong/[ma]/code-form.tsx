"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/app/[lang]/_components/icons";
import { enterCodeAction, type CodeState } from "./actions";
import { useExtracted } from "next-intl";

/** BN01, BN01b: bàn phím số lớn, 4 ô mã. Nhập đủ 4 số thì tự gửi. */
export function CodeForm({ qrToken, pidCode }: { qrToken: string; pidCode: boolean }) {
  const t = useExtracted();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [state, action, pending] = useActionState(async (prev: CodeState, data: FormData) => {
    const r = await enterCodeAction(qrToken, prev, data);
    if (r?.ok) router.replace(`/phong/${qrToken}`);
    return r;
  }, null);
  const wrong = !!state && !state.ok && !pending && code.length === 4;

  const submit = (value: string) => {
    const data = new FormData();
    data.set("code", value);
    startTransition(() => action(data));
  };
  const press = (d: string) => {
    if (pending) return;
    const next = (wrong ? "" : code).concat(d).slice(0, 4);
    setCode(next);
    if (next.length === 4) submit(next);
  };
  const back = () => setCode((c) => (wrong ? "" : c.slice(0, -1)));

  // Bàn phím thật (máy tính, điện thoại có bàn phím) cũng nhập được.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const box = (i: number) => {
    const ch = code[i];
    const cur = !wrong && i === code.length;
    return (
      <span
        key={i}
        className={`num flex h-[72px] w-16 items-center justify-center rounded-[14px] border-2 text-[32px] font-bold ${
          wrong ? "border-danger bg-[#FFFBFA] text-danger" : cur ? "border-primary bg-surface" : "border-line bg-surface"
        }`}
      >
        {ch ?? ""}
      </span>
    );
  };

  return (
    <>
      <main className="flex flex-1 flex-col gap-6 px-5 pt-7 pb-5">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-semibold">{t("Nhập mã đặt món")}</h1>
          <p className="meta">
            {pidCode ? t("4 số cuối mã người bệnh (PID). Chưa biết mã thì hỏi điều dưỡng khoa") : t("Mã 4 số điều dưỡng khoa đã cấp. Chưa có mã thì hỏi điều dưỡng khoa")}
          </p>
        </div>
        <div className="flex flex-col items-center gap-2.5">
          <div className="flex gap-3" role="group" aria-label={t("Đã nhập {n, number} trên 4 số", { n: code.length })}>
            {[0, 1, 2, 3].map(box)}
          </div>
          <div aria-live="polite" className="flex min-h-6 flex-col items-center gap-1 text-center">
            {wrong && (
              <>
                <span className="flex items-center gap-1.5 text-[15px] font-semibold text-danger">
                  <Icon name="warn" size={18} />
                  {state.message}
                  {typeof state.remaining === "number" && ` · ${t("còn {n, number} lần", { n: state.remaining })}`}
                </span>
                <span className="text-[15px] text-muted">{t("Không vào được thì hỏi điều dưỡng khoa.")}</span>
              </>
            )}
            {pending && <span className="text-[15px] text-muted">{t("Đang kiểm tra…")}</span>}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <Key key={d} onClick={() => press(d)}>
              {d}
            </Key>
          ))}
          <Key onClick={() => setCode("")} small>
            {t("Xóa hết")}
          </Key>
          <Key onClick={() => press("0")}>0</Key>
          <Key onClick={back} label={t("Xóa một số")}>
            <Icon name="backspace" />
          </Key>
        </div>
      </main>
      {/* Đủ 4 số là tự gửi nên không cần nút "Vào đặt món"; chỉ hiện "Thử lại" khi sai. */}
      {wrong && (
        <footer className="flex flex-none flex-col gap-2 bg-surface px-5 py-4 shadow-[0_-2px_8px_rgba(28,42,56,.06)]">
          <button type="button" className="btn btn-pri min-h-14 w-full" onClick={() => setCode("")}>
            {t("Thử lại")}
          </button>
        </footer>
      )}
    </>
  );
}

function Key({ children, onClick, small, label }: { children: React.ReactNode; onClick: () => void; small?: boolean; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`flex h-16 items-center justify-center rounded-[14px] border border-line bg-surface text-ink active:bg-soft ${
        small ? "text-[15px] font-medium" : "num text-[26px] font-semibold"
      }`}
    >
      {children}
    </button>
  );
}
