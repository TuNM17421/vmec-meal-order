"use client";

import { Icon } from "@/app/[lang]/_components/icons";
import { useExtracted } from "next-intl";

export function PrintButton({ label }: { label?: string }) {
  const t = useExtracted();
  return (
    <button type="button" onClick={() => window.print()} className="btn btn-ghost w-full justify-start">
      <Icon name="print" />
      {label ?? t("In phiếu mã")}
    </button>
  );
}
