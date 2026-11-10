"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/app/_components/icons";
import { enterCodeAction, type CodeState } from "./actions";

/** BN01, BN01b: bàn phím số lớn, 4 ô mã. Nhập đủ 4 số thì tự gửi. */
export function CodeForm({ qrToken }: { qrToken: string }) {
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
          <h1 className="text-2xl font-semibold">Nhập mã đặt món</h1>
          <p className="meta">Mã 4 số điều dưỡng khoa đưa khi nhận phòng</p>
        </div>
        <div className="flex flex-col items-center gap-2.5">
          <div className="flex gap-3" role="group" aria-label={`Đã nhập ${code.length} trên 4 số`}>
            {[0, 1, 2, 3].map(box)}
          </div>
          <p aria-live="polite" className="flex min-h-6 items-center gap-1.5 text-[15px] font-semibold text-danger">
            {wrong && (
              <>
                <Icon name="warn" size={18} />
                {state.message}
                {typeof state.remaining === "number" && ` · còn ${state.remaining} lần`}
              </>
            )}
            {pending && <span className="font-normal text-muted">Đang kiểm tra…</span>}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <Key key={d} onClick={() => press(d)}>
              {d}
            </Key>
          ))}
          <Key onClick={() => setCode("")} small>
            Xóa hết
          </Key>
          <Key onClick={() => press("0")}>0</Key>
          <Key onClick={back} label="Xóa một số">
            <Icon name="close" />
          </Key>
        </div>
      </main>
      <footer className="flex flex-none flex-col gap-2 bg-surface px-5 py-4 shadow-[0_-2px_8px_rgba(28,42,56,.06)]">
        <button
          type="button"
          className="btn btn-pri min-h-14 w-full"
          disabled={pending || (!wrong && code.length !== 4)}
          onClick={() => (wrong ? setCode("") : submit(code))}
        >
          {wrong ? "Thử lại" : "Vào đặt món"}
        </button>
        <p className="meta text-center">Quên mã? Hỏi điều dưỡng khoa để cấp mã mới</p>
      </footer>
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
