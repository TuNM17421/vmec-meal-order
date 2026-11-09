"use client";

import { Icon } from "@/app/_components/icons";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="btn btn-ghost w-full justify-start">
      <Icon name="print" />
      In phiếu mã
    </button>
  );
}
