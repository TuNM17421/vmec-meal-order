"use client";

import { useState } from "react";
import { Icon } from "@/app/_components/icons";
import { markPrintedAction } from "../../actions";

/** Ghi nhận "đã in" cho các phòng rồi mở hộp in của trình duyệt. */
export function PrintAndMark({ roomIds }: { roomIds: number[] }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy || !roomIds.length}
      onClick={async () => {
        setBusy(true);
        try {
          await markPrintedAction(roomIds);
        } finally {
          setBusy(false);
        }
        window.print();
      }}
      className="btn btn-pri w-full"
    >
      <Icon name="print" />
      {busy ? "Đang chuẩn bị…" : "In"}
    </button>
  );
}
