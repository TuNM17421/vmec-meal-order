"use client";

import { useState } from "react";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import { TIER_LABEL } from "@/app/[lang]/_components/dept";
import { Icon } from "@/app/[lang]/_components/icons";
import { addRoomAction } from "../actions";
import { useExtracted, useLocale } from "next-intl";
import { tr } from "@/i18n/server-text";

/** Dạng của số phòng: chữ thành A, số thành 9 (PH3B.12 → AA9A.99), để so với các phòng khác trong khoa. */
const shape = (code: string) => code.trim().toUpperCase().replace(/[A-Z]/g, "A").replace(/[0-9]/g, "9");

/** Thêm phòng: số phòng, hạng phòng. Số phòng khác kiểu các phòng khác trong khoa thì nhắc nhẹ, không chặn. */
export function AddRoomForm({ departmentId, codes }: { departmentId: number; codes: string[] }) {
  const [code, setCode] = useState("");
  const t = useExtracted();
  const locale = useLocale();
  const counts = new Map<string, number>();
  for (const c of codes) counts.set(shape(c), (counts.get(shape(c)) ?? 0) + 1);
  const usual = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const sample = codes.find((c) => shape(c) === usual);
  const odd = code.trim().length >= 2 && !!usual && shape(code) !== usual;
  return (
    <ActionForm action={addRoomAction} className="card flex flex-wrap items-start gap-3 p-4" onSuccess={() => setCode("")}>
      <input type="hidden" name="departmentId" value={departmentId} />
      <label className="flex w-52 flex-col gap-1.5">
        <span className="text-[15px] font-semibold">{t("Số phòng")}</span>
        <input
          name="code"
          required
          minLength={2}
          maxLength={12}
          pattern="[A-Za-z0-9.\-]+"
          title={t("Số phòng chỉ gồm chữ, số, dấu chấm hoặc gạch ngang")}
          placeholder={t("vd. {code}", { code: sample ?? "PH3B.16" })}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="inp min-h-12 uppercase placeholder:normal-case"
        />
        <FieldMessage name="code" />
        {odd && (
          <span className="flex items-start gap-1.5 text-sm text-d-dtd">
            <Icon name="warn" size={18} />
            {t("Khác kiểu số các phòng khác trong khoa (vd. {code}). Vẫn thêm được.", { code: sample ?? "" })}
          </span>
        )}
      </label>
      <label className="flex w-40 flex-col gap-1.5">
        <span className="text-[15px] font-semibold">{t("Hạng phòng")}</span>
        <select name="tier" defaultValue="THUONG" className="inp min-h-12">
          {(Object.keys(TIER_LABEL) as (keyof typeof TIER_LABEL)[]).map((k) => (
            <option key={k} value={k}>
              {tr(locale, TIER_LABEL[k])}
            </option>
          ))}
        </select>
      </label>
      <SubmitButton variant="secondary" className="self-end" pendingText={t("Đang thêm…")}>
        <Icon name="plus" size={20} />
        {t("Thêm phòng")}
      </SubmitButton>
    </ActionForm>
  );
}
