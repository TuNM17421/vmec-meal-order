"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/app/[lang]/_components/icons";
import { markPrintedAction } from "../../actions";
import { useExtracted } from "next-intl";

/**
 * Mở hộp in của trình duyệt. Không ghi "đã in" khi bấm In (người dùng có thể hủy hộp in hay máy in kẹt giấy):
 * hộp in đóng thì hỏi "Đã in xong N tờ chưa?", chỉ ghi khi chọn "Đã in xong".
 */
export function PrintAndMark({ roomIds, back }: { roomIds: number[]; back: string }) {
  const [busy, setBusy] = useState(false);
  const ask = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const t = useExtracted();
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
        {t("In {n, plural, other {# tờ}}", { n })}
      </button>
      <dialog
        ref={ask}
        aria-labelledby="printed-title"
        className="m-auto w-[440px] max-w-[calc(100vw-32px)] rounded-[18px] bg-surface p-6 text-ink shadow-[0_12px_32px_rgba(28,42,56,.25)] backdrop:bg-[rgba(28,42,56,.45)] print:hidden"
      >
        <div className="flex flex-col gap-3.5">
          <h2 id="printed-title" className="text-xl font-semibold">
            {t("Đã in xong {n, plural, other {# tờ}} chưa?", { n })}
          </h2>
          <p className="text-[15px]">
            {t("Chọn “Đã in xong” để ghi ngày in cho {n, plural, other {# phòng}}. Hủy in hoặc máy in lỗi thì chọn “Chưa, để sau”, các phòng vẫn ghi là chưa in.", { n })}
          </p>
          <div className="flex flex-wrap justify-end gap-2.5">
            <button type="button" className="btn btn-ghost" onClick={() => ask.current?.close()}>
              {t("Chưa, để sau")}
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
              {busy ? t("Đang ghi…") : t("Đã in xong")}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
