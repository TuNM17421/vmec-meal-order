import type { StaffRole } from "@prisma/client";
import { ROLE_LABEL } from "@/server/admin";
import { deptShort } from "@/app/[lang]/_components/dept";
import { FieldMessage } from "@/app/[lang]/_components/action-form";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

// Phần dùng chung của danh sách Tài khoản (form thêm) và trang chi tiết một tài khoản (form sửa).

export const ROLES: StaffRole[] = ["NURSE", "PVP", "KITCHEN", "ADMIN"];
export const ROLE_TONE: Record<StaffRole, string> = { NURSE: "text-ok", PVP: "text-primary-hover", KITCHEN: "text-d-dtd", ADMIN: "text-ink" };
export const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export async function RoleChips({ value }: { value?: StaffRole }) {
  const t = await getExtracted();
  const locale = await getLocale();
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-base font-semibold">{t("Vai trò")}</legend>
      <div className="grid grid-cols-2 gap-2">
        {ROLES.map((r) => (
          <label key={r} className="chip min-h-11 justify-center">
            <input type="radio" name="role" value={r} defaultChecked={r === value} required className="sr-only" />
            {tr(locale, ROLE_LABEL[r])}
          </label>
        ))}
      </div>
      <FieldMessage name="role" />
    </fieldset>
  );
}

export type DeptRow = { id: number; name: string; floor: number };

/** Phần hồ sơ trong form tài khoản: họ tên, mã nhân viên, khoa phụ trách. Đều không bắt buộc. */
export async function ProfileFields({ value, departments }: { value?: { fullName: string | null; employeeCode: string | null; departmentIds: number[] }; departments: DeptRow[] }) {
  const t = await getExtracted();
  return (
    <>
      <div className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-base font-semibold">
            {t("Họ tên")} <span className="meta font-normal">{t("không bắt buộc")}</span>
          </span>
          <input name="fullName" minLength={2} maxLength={60} defaultValue={value?.fullName ?? ""} autoComplete="off" className="inp" />
          <FieldMessage name="fullName" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-base font-semibold">
            {t("Mã nhân viên")} <span className="meta font-normal">{t("không bắt buộc")}</span>
          </span>
          <input
            name="employeeCode"
            maxLength={20}
            pattern="[A-Za-z0-9._\-]{2,20}"
            title={t("Mã nhân viên 2 đến 20 ký tự: chữ không dấu, số, dấu chấm, gạch")}
            defaultValue={value?.employeeCode ?? ""}
            autoComplete="off"
            className="inp num uppercase"
          />
          <FieldMessage name="employeeCode" />
        </label>
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-base font-semibold">{t("Khoa phụ trách")}</legend>
        <div className="flex flex-wrap gap-2">
          {departments.map((d) => (
            <label key={d.id} className="chip min-h-11" title={d.name}>
              <input type="checkbox" name="departmentIds" value={d.id} defaultChecked={value?.departmentIds.includes(d.id)} className="sr-only" />
              {deptShort(d.name)}
            </label>
          ))}
        </div>
        <FieldMessage name="departmentIds" />
        <span className="meta">{t("Điều dưỡng, phục vụ phòng mở app là vào sẵn khoa phụ trách; vẫn đổi được sang khoa khác.")}</span>
      </fieldset>
    </>
  );
}

