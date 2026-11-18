"use client";

import { Icon } from "@/app/[lang]/_components/icons";

export function PrintButton({ label = "In phiếu mã" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="btn btn-ghost w-full justify-start">
      <Icon name="print" />
      {label}
    </button>
  );
}
