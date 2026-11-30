"use client";

// Sửa thông tin điều dưỡng nhập sai khi nhận bệnh nhân (mỗi lượt nằm viện một lần, máy chủ chặn).
// Chỉ sửa họ tên, PID, giới tính, ngày sinh. Nhầm hẳn người thì cho ra viện rồi nhận lại.

import Link from "next/link";
import { useState } from "react";
import { useExtracted } from "next-intl";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { DatePicker } from "@/app/[lang]/_components/date-picker";
import { Icon } from "@/app/[lang]/_components/icons";
import { correctPatientAction } from "./actions";
import { cleanName, FieldError, NAME_RE, PID_RE, StickyBar } from "./patient-fields";

type Info = { pid: string; fullName: string; gender: string; birthDate: string };
type Key = keyof Info;
const dmy = (d: string) => d.split("-").reverse().join("/");

export function EditPatientForm(props: { admissionId: number; current: Info; codeFollowsPid: boolean; today: string; cancelHref: string }) {
  const tx = useExtracted();
  const [v, setV] = useState<Info>(props.current);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Key | "reason" | "same", string>>>({});
  const set = (k: Key, value: string) => {
    setV((s) => ({ ...s, [k]: value }));
    setErrors((s) => ({ ...s, [k]: undefined, same: undefined }));
  };
  const genders: Record<string, string> = { NAM: tx("Nam"), NU: tx("Nữ") };
  const labels: Record<Key, string> = { pid: "PID", fullName: tx("Họ và tên"), gender: tx("Giới tính"), birthDate: tx("Ngày sinh") };
  const reasons = { TYPO: tx("Gõ sai khi nhận"), SCAN: tx("Quét nhầm mã vạch"), REPORTED: tx("Người bệnh, người nhà báo lại") };
  const next: Info = { ...v, fullName: cleanName(v.fullName) };
  const diff = (Object.keys(labels) as Key[]).filter((k) => next[k] !== props.current[k]);
  const show = (k: Key, x: string) => (!x ? tx("trống") : k === "gender" ? genders[x] : k === "birthDate" ? dmy(x) : x);

  function validate() {
    const e: typeof errors = {};
    if (!PID_RE.test(next.pid)) e.pid = tx("PID gồm đúng 9 chữ số");
    if (!NAME_RE.test(next.fullName)) e.fullName = tx("Họ tên chỉ gồm chữ cái và khoảng trắng, 2 đến 80 ký tự");
    if (!next.gender) e.gender = tx("Chưa chọn giới tính");
    if (!next.birthDate) e.birthDate = tx("Chưa có ngày sinh hợp lệ");
    if (!reason) e.reason = tx("Chưa chọn lý do sửa");
    if (!diff.length) e.same = tx("Chưa có thông tin nào thay đổi");
    setErrors(e);
    const first = Object.keys(e)[0];
    if (first) document.getElementById(`f-${first}`)?.focus();
    return !first;
  }

  return (
    <ActionForm
      action={correctPatientAction}
      notice="page"
      validate={validate}
      className="flex flex-1 flex-col gap-5"
      confirm={{
        title: tx("Lưu thay đổi này?"),
        body: (
          <dl className="flex flex-col gap-2 text-lg">
            {diff.map((k) => (
              <div key={k}>
                <dt className="meta">{labels[k]}</dt>
                <dd className="[overflow-wrap:anywhere]">
                  {show(k, props.current[k])} → <b>{show(k, next[k])}</b>
                </dd>
              </div>
            ))}
            {props.codeFollowsPid && diff.includes("pid") && (
              <div className="note text-base">{tx("Mã đặt món đổi theo 4 số cuối PID mới. Người nhà phải nhập lại, nhớ báo mã mới.")}</div>
            )}
          </dl>
        ),
        confirmLabel: tx("Lưu"),
        cancelLabel: tx("Xem lại"),
        danger: false,
        note: tx("Dùng hết lượt sửa. Sai nữa thì phải nhờ quản trị mở thêm."),
      }}
    >
      <input type="hidden" name="admissionId" value={props.admissionId} />
      <input type="hidden" name="birthDate" value={v.birthDate} />
      <p className="note text-base">{tx("Chỉ để sửa thông tin gõ sai của đúng người này. Nếu nhầm hẳn người, hãy cho ra viện rồi nhận lại: suất ăn và kiêng khem không chuyển sang người khác.")}</p>
      <div className="grid max-w-[880px] gap-4 md:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-base font-semibold">
          PID
          <input id="f-pid" name="pid" value={v.pid} inputMode="numeric" autoComplete="off" maxLength={9} className="inp num font-normal" aria-invalid={!!errors.pid} onChange={(e) => set("pid", e.target.value.replace(/\D/g, "").slice(0, 9))} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
          <FieldError id="e-pid">{errors.pid}</FieldError>
        </label>
        <label className="flex flex-col gap-1.5 text-base font-semibold">
          {labels.fullName}
          <input id="f-fullName" name="fullName" value={v.fullName} autoComplete="off" spellCheck={false} maxLength={80} className="inp font-normal" aria-invalid={!!errors.fullName} onChange={(e) => set("fullName", e.target.value)} />
          <FieldError id="e-fullName">{errors.fullName}</FieldError>
        </label>
        <fieldset>
          <legend className="mb-1.5 text-base font-semibold">{labels.gender}</legend>
          <div className="flex gap-2">
            {Object.entries(genders).map(([k, name], i) => (
              <label key={k} className="chip">
                <input id={i ? undefined : "f-gender"} type="radio" name="gender" value={k} checked={v.gender === k} onChange={() => set("gender", k)} className="sr-only" />
                {name}
              </label>
            ))}
          </div>
          <FieldError id="e-gender">{errors.gender}</FieldError>
        </fieldset>
        <div className="flex flex-col gap-1.5 text-base font-semibold">
          <label htmlFor="f-birthDate">{labels.birthDate}</label>
          <DatePicker id="f-birthDate" value={v.birthDate} onChange={(x) => set("birthDate", x)} max={props.today} initial={`${Number(props.today.slice(0, 4)) - 50}-01-01`} placeholder={tx("Mở lịch chọn ngày sinh")} invalid={!!errors.birthDate} describedBy={errors.birthDate ? "e-birthDate" : undefined} />
          <FieldError id="e-birthDate">{errors.birthDate}</FieldError>
        </div>
      </div>
      <fieldset>
        <legend className="mb-2.5 text-lg font-bold">{tx("Lý do sửa")}</legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(reasons).map(([k, name], i) => (
            <label key={k} className="chip">
              <input id={i ? undefined : "f-reason"} type="radio" name="reason" value={k} checked={reason === k} onChange={() => { setReason(k); setErrors((s) => ({ ...s, reason: undefined })); }} className="sr-only" />
              {name}
            </label>
          ))}
        </div>
        <FieldError id="e-reason">{errors.reason}</FieldError>
      </fieldset>
      <FieldError id="e-same">{errors.same}</FieldError>
      <StickyBar>
        <span className="meta flex flex-1 items-center gap-1.5">
          <Icon name="warn" size={16} />
          {tx("Chỉ sửa được một lần. Lưu báo lỗi thì không mất lượt.")}
        </span>
        <span className="flex gap-2.5">
          <Link href={props.cancelHref} className="btn btn-ghost min-h-[60px] px-6 no-underline">
            {tx("Hủy bỏ")}
          </Link>
          <SubmitButton className="min-h-[60px] px-8">{tx("Xem lại và lưu")}</SubmitButton>
        </span>
      </StickyBar>
    </ActionForm>
  );
}
