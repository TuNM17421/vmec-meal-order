"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/app/[lang]/_components/icons";
import { markPrintedAction } from "../../actions";

/**
 * Mở hộp in của trình duyệt. Không ghi "đã in" khi bấm In (người dùng có thể hủy hộp in hay máy in kẹt giấy):
 * hộp in đóng thì hỏi "Đã in xong N tờ chưa?", chỉ ghi khi chọn "Đã in xong".
 */
export function PrintAndMark({ roomIds, back }: { roomIds: number[]; back: string }) {
  const [busy, setBusy] = useState(false);
  const ask = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const n = roomIds.length;
  return (
    <>
      <button
        type="button"
        disabled={!n}
        onClick={() => {
          // Hộp in đóng (in xong hay hủy) thì hỏi lại. afterprint chạy cả khi trình duyệt không chặn ở window.print().
          window.addEventListener("afterprint", () => ask.current?.showModal(), { once: true });
          window.print();
        }}
        className="btn btn-pri w-full"
      >
        <Icon name="print" />
        In {n} tờ
      </button>
      <dialog
        ref={ask}
        aria-labelledby="printed-title"
        className="m-auto w-[440px] max-w-[calc(100vw-32px)] rounded-[18px] bg-surface p-6 text-ink shadow-[0_12px_32px_rgba(28,42,56,.25)] backdrop:bg-[rgba(28,42,56,.45)] print:hidden"
      >
        <div className="flex flex-col gap-3.5">
          <h2 id="printed-title" className="text-xl font-semibold">
            Đã in xong {n} tờ chưa?
          </h2>
          <p className="text-[15px]">Chọn &quot;Đã in xong&quot; để ghi ngày in cho {n} phòng. Hủy in hoặc máy in lỗi thì chọn &quot;Chưa, để sau&quot;, các phòng vẫn ghi là chưa in.</p>
          <div className="flex flex-wrap justify-end gap-2.5">
            <button type="button" className="btn btn-ghost" onClick={() => ask.current?.close()}>
              Chưa, để sau
            </button>
            <button
              type="button"
              disabled={busy}
              className="btn btn-pri"
              onClick={async () => {
                setBusy(true);
                try {
                  await markPrintedAction(roomIds);
                } finally {
                  setBusy(false);
                }
                ask.current?.close();
                router.push(back);
              }}
            >
              {busy ? "Đang ghi…" : "Đã in xong"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
