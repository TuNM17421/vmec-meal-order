import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { StaffRole } from "@prisma/client";
import { db } from "@/server/db";
import { ROLE_LABEL, listDepartments, listStaff } from "@/server/admin";
import { deptShort } from "@/app/[lang]/_components/dept";
import { requireStaff } from "@/server/session";
import { vnDayMonth, vnTime } from "@/server/time";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { AdminShell } from "../shell";
import { createStaffAction, staffCommandAction, updateStaffAction } from "../actions";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Tài khoản · Quản trị") };
}

/** AD01: tài khoản nhân viên. Thêm, sửa vai trò, mở khóa, đặt lại mật khẩu, khóa. */
export default function StaffPage({ searchParams }: PageProps<"/[lang]/admin/accounts">) {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="p-6">
            <CardSkeleton rows={5} />
          </div>
        </>
      }
    >
      <Staff searchParams={searchParams} />
    </Suspense>
  );
}

const ROLES: StaffRole[] = ["NURSE", "PVP", "KITCHEN", "ADMIN"];
const ROLE_TONE: Record<StaffRole, string> = { NURSE: "text-ok", PVP: "text-primary-hover", KITCHEN: "text-d-dtd", ADMIN: "text-ink" };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function RoleChips({ value }: { value?: StaffRole }) {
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

type DeptRow = { id: number; name: string; floor: number };

/** Phần hồ sơ trong form tài khoản: họ tên, mã nhân viên, khoa phụ trách. Đều không bắt buộc. */
async function ProfileFields({ value, departments }: { value?: { fullName: string | null; employeeCode: string | null; departmentIds: number[] }; departments: DeptRow[] }) {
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

async function Staff({ searchParams }: Pick<PageProps<"/[lang]/admin/accounts">, "searchParams">) {
  await connection();
  const me = await requireStaff("admin");
  const t = await getExtracted();
  const locale = await getLocale();
  const role = (r: StaffRole) => tr(locale, ROLE_LABEL[r]);
  const sp = await searchParams;
  const q = (one(sp.q) ?? "").trim().toLowerCase();
  const [all, departments] = await Promise.all([listStaff(db), listDepartments(db)]);
  const deptName = new Map(departments.map((d) => [d.id, deptShort(d.name)]));
  const loc = (["locked", "disabled"] as const).find((x) => x === one(sp.filter));
  const vai = ROLES.find((r) => r === one(sp.role));
  const rows = all.filter(
    (s) =>
      (!q ||
        s.username.includes(q) ||
        s.displayName.toLowerCase().includes(q) ||
        !!s.fullName?.toLowerCase().includes(q) ||
        !!s.employeeCode?.toLowerCase().includes(q)) &&
      (!vai || s.role === vai) &&
      (loc === "locked" ? s.active && !!s.lockedUntil : loc === "disabled" ? !s.active : true),
  );
  const sel = all.find((s) => String(s.id) === one(sp.id));
  const adding = one(sp.create) === "1";
  // Giữ bộ lọc khi mở, đóng khung sửa.
  const keep = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: q || undefined, filter: loc, role: vai, ...extra })) if (v) p.set(k, v);
    const str = p.toString();
    return `/admin/accounts${str ? `?${str}` : ""}`;
  };
  const close = keep({});
  const link = (id: number) => keep({ id: String(id) });
  const counts = { all: all.length, locked: all.filter((s) => s.active && s.lockedUntil).length, off: all.filter((s) => !s.active).length };
  // Màn dọc (dưới 1024px): khung thêm, sửa thành tấm trượt từ dưới lên, che trên bảng; bấm nền mờ để đóng.
  const sheet =
    "fixed inset-x-0 bottom-0 z-40 max-h-[88dvh] overflow-y-auto rounded-t-sheet shadow-[0_-12px_32px_rgba(28,42,56,.25)] lg:static lg:z-auto lg:max-h-none lg:overflow-visible lg:rounded-none lg:shadow-none";
  const backdrop = (
    <Link href={close} aria-label={t("Đóng")} className="fixed inset-0 z-30 bg-scrim lg:hidden" />
  );

  const aside = adding ? (
    <>
    {backdrop}
    <aside className={`flex w-full flex-none flex-col gap-4 border-t border-line bg-surface px-6 py-5 lg:w-[400px] lg:border-t-0 lg:border-l ${sheet}`}>
      <span aria-hidden className="h-[5px] w-11 self-center rounded bg-line lg:hidden" />
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">{t("Thêm tài khoản")}</h2>
        <Link href={close} aria-label={t("Đóng")} className="flex size-11 items-center justify-center rounded-xl text-ink">
          <Icon name="close" />
        </Link>
      </div>
      <ActionForm action={createStaffAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-base font-semibold">{t("Tên đăng nhập")}</span>
          <input
            name="username"
            required
            minLength={3}
            maxLength={32}
            pattern="[A-Za-z0-9._\-]+"
            title={t("Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm hoặc gạch")}
            autoComplete="off"
            placeholder={t("vd. {x}", { x: "pvp05" })}
            className="inp"
          />
          <FieldMessage name="username" />
          <span className="meta">{t("Chữ không dấu, số, dấu chấm hoặc gạch")}</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-base font-semibold">{t("Tên hiển thị")}</span>
          <input name="displayName" required minLength={2} maxLength={40} placeholder={t("vd. {x}", { x: "PVP 05" })} className="inp" />
          <FieldMessage name="displayName" />
          <span className="meta">{t("Mã nhân viên hoặc tên viết tắt, hiện ở thanh trên và lịch sử phiếu")}</span>
        </label>
        <RoleChips />
        <ProfileFields departments={departments} />
        <SubmitButton className="w-full">{t("Tạo tài khoản")}</SubmitButton>
        <p className="meta">{t("Hệ thống sinh mật khẩu tạm và chỉ hiện một lần sau khi tạo. Lần đăng nhập đầu, người dùng phải đổi mật khẩu.")}</p>
      </ActionForm>
    </aside>
    </>
  ) : sel ? (
    <>
    {backdrop}
    <aside className={`flex w-full flex-none flex-col gap-4 border-t border-line bg-surface px-6 py-5 lg:w-[400px] lg:border-t-0 lg:border-l ${sheet}`}>
      <span aria-hidden className="h-[5px] w-11 self-center rounded bg-line lg:hidden" />
      <div className="flex items-center justify-between">
        <h2 className="num text-xl font-semibold">{sel.username}</h2>
        <Link href={close} aria-label={t("Đóng")} className="flex size-11 items-center justify-center rounded-xl text-ink">
          <Icon name="close" />
        </Link>
      </div>
      {!sel.active ? (
        <div className="alert-danger items-center">
          <Icon name="lock" />
          <span className="text-base">
            {t.rich("<b>Đã khóa</b> · không đăng nhập được", { b: (c) => <b>{c}</b> })}
          </span>
        </div>
      ) : sel.lockedUntil ? (
        <div className="alert-danger items-center">
          <Icon name="lock" />
          <span className="text-base">
            {t.rich("<b>Tạm khóa</b> vì sai mật khẩu 5 lần · mở lúc {time}", { time: vnTime(sel.lockedUntil), b: (c) => <b>{c}</b> })}
          </span>
        </div>
      ) : null}
      <span className="meta">
        {sel.lastLoginAt ? t("Đăng nhập gần nhất {time} {date}", { time: vnTime(sel.lastLoginAt), date: vnDayMonth(sel.lastLoginAt) }) : t("Chưa đăng nhập lần nào")}
        {sel.mustChangePassword && ` · ${t("đang dùng mật khẩu tạm")}`}
      </span>
      <ActionForm key={sel.id} action={updateStaffAction} className="flex flex-col gap-4">
        <input type="hidden" name="id" value={sel.id} />
        <label className="flex flex-col gap-1.5">
          <span className="text-base font-semibold">{t("Tên hiển thị")}</span>
          <input name="displayName" required minLength={2} maxLength={40} defaultValue={sel.displayName} className="inp" />
          <FieldMessage name="displayName" />
        </label>
        <RoleChips value={sel.role} />
        <ProfileFields value={sel} departments={departments} />
        {sel.phoneExt && <span className="meta">{t("Số máy lẻ (nhân viên tự sửa): {ext}", { ext: sel.phoneExt })}</span>}
        <SubmitButton className="w-full">{t("Lưu thay đổi")}</SubmitButton>
      </ActionForm>
      <div className="mt-auto flex flex-col gap-2 border-t border-line pt-4">
        {sel.lockedUntil && sel.active && (
          <ActionForm action={staffCommandAction}>
            <input type="hidden" name="id" value={sel.id} />
            <input type="hidden" name="cmd" value="unlock" />
            <SubmitButton className="w-full">{t("Mở khóa ngay")}</SubmitButton>
          </ActionForm>
        )}
        <ActionForm
          action={staffCommandAction}
          confirm={{
            title: t("Đặt lại mật khẩu {name}?", { name: sel.username }),
            body: <p className="text-base">{t("Mật khẩu cũ hết dùng được, các máy đang đăng nhập bằng tài khoản này bị đăng xuất.")}</p>,
            confirmLabel: t("Đặt lại"),
            danger: false,
            note: t("Mật khẩu tạm chỉ hiện một lần."),
          }}
        >
          <input type="hidden" name="id" value={sel.id} />
          <input type="hidden" name="cmd" value="reset" />
          <SubmitButton variant="secondary" className="w-full" pendingText={t("Đang đặt lại…")}>
            <Icon name="key" size={22} />
            {t("Đặt lại mật khẩu")}
          </SubmitButton>
        </ActionForm>
        {sel.id !== me.id &&
          (sel.active ? (
            <ActionForm
              action={staffCommandAction}
              confirm={{
                title: t("Khóa tài khoản {name}?", { name: sel.username }),
                body: <p className="text-base">{t("Dùng khi nhân viên nghỉ việc hoặc mất máy. Mọi máy đang đăng nhập bị đăng xuất ngay.")}</p>,
                confirmLabel: t("Khóa tài khoản"),
                note: t("Mở lại được bất cứ lúc nào."),
              }}
            >
              <input type="hidden" name="id" value={sel.id} />
              <input type="hidden" name="cmd" value="lock" />
              <SubmitButton variant="secondary" className="w-full !text-danger" pendingText={t("Đang khóa…")}>
                {t("Khóa tài khoản")}
              </SubmitButton>
            </ActionForm>
          ) : (
            <ActionForm action={staffCommandAction}>
              <input type="hidden" name="id" value={sel.id} />
              <input type="hidden" name="cmd" value="activate" />
              <SubmitButton className="w-full">{t("Mở lại tài khoản")}</SubmitButton>
            </ActionForm>
          ))}
      </div>
    </aside>
    </>
  ) : undefined;

  return (
    <AdminShell aside={aside}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">
          {t("Tài khoản")} <span className="meta num">· {all.length}</span>
        </h1>
        <div className="flex flex-wrap gap-2.5">
          <form action="/admin/accounts" className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted">
              <Icon name="search" size={20} />
            </span>
            <input name="q" type="search" defaultValue={q} placeholder={t("Tìm tài khoản")} aria-label={t("Tìm theo tên đăng nhập, tên, họ tên, mã nhân viên")} className="inp min-h-12 w-60 pl-11" />
          </form>
          <Link href={keep({ moi: "1" })} className="btn btn-pri min-h-12 no-underline">
            <Icon name="plus" size={22} />
            {t("Thêm tài khoản")}
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2" aria-label={t("Lọc tài khoản")}>
        {(
          [
            [undefined, `${t("Tất cả")} · ${counts.all}`],
            ["locked", `${t("Đang tạm khóa")} · ${counts.locked}`],
            ["disabled", `${t("Đã khóa")} · ${counts.off}`],
          ] as const
        ).map(([v, label]) => (
          <Link key={label} href={keep({ filter: v, id: undefined })} aria-current={loc === v ? "true" : undefined} className={`chip min-h-11 no-underline ${loc === v ? "on" : ""}`}>
            {label}
          </Link>
        ))}
        <span aria-hidden className="mx-1 h-6 border-l border-line" />
        <Link href={keep({ role: undefined })} aria-current={!vai ? "true" : undefined} className={`chip min-h-11 no-underline ${!vai ? "on" : ""}`}>
          {t("Mọi vai trò")}
        </Link>
        {ROLES.map((r) => (
          <Link key={r} href={keep({ role: r })} aria-current={vai === r ? "true" : undefined} className={`chip min-h-11 no-underline ${vai === r ? "on" : ""}`}>
            {role(r)}
          </Link>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="num w-full border-collapse text-base">
          <thead>
            <tr className="text-left text-sm text-muted">
              <th className="border-b border-line px-3 py-2.5 font-semibold whitespace-nowrap lg:px-4">{t("Tên đăng nhập")}</th>
              <th className="border-b border-line px-3 py-2.5 font-semibold whitespace-nowrap lg:px-4">{t("Tên hiển thị")}</th>
              <th className="border-b border-line px-3 py-2.5 font-semibold whitespace-nowrap lg:px-4">{t("Vai trò")}</th>
              <th className="border-b border-line px-3 py-2.5 font-semibold whitespace-nowrap lg:px-4">{t("Trạng thái")}</th>
              <th className="hidden border-b border-line px-3 py-2.5 font-semibold whitespace-nowrap lg:table-cell lg:px-4">{t("Đăng nhập gần nhất")}</th>
              <th className="border-b border-line px-3 py-2.5 lg:px-4" />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} className={s.id === sel?.id ? "bg-primary-soft" : ""}>
                <td className="border-b border-line px-3 py-3 font-semibold lg:px-4">{s.username}</td>
                <td className="border-b border-line px-3 py-3 lg:px-4">
                  <span className="flex flex-col">
                    <span className="whitespace-nowrap">{s.displayName}</span>
                    {(s.fullName || s.employeeCode || s.departmentIds.length > 0) && (
                      <span className="meta max-w-[240px] truncate" title={[s.fullName, s.employeeCode].filter(Boolean).join(" · ") || undefined}>
                        {[s.fullName, s.employeeCode, s.departmentIds.map((d) => deptName.get(d)).filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                </td>
                <td className="border-b border-line px-3 py-3 lg:px-4">
                  <span className={`pill whitespace-nowrap bg-ground ${ROLE_TONE[s.role]}`}>{role(s.role)}</span>
                </td>
                <td className="border-b border-line px-3 py-3 lg:px-4">
                  {!s.active ? (
                    <span className="pill pill-off">{t("Đã khóa")}</span>
                  ) : s.lockedUntil ? (
                    <span className="pill pill-warn">{t("Khóa · sai 5 lần")}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-ok">
                      <Icon name="check" size={18} />
                      {t("Hoạt động")}
                    </span>
                  )}
                </td>
                <td className="hidden border-b border-line px-3 py-3 whitespace-nowrap text-muted lg:table-cell lg:px-4">
                  {s.lastLoginAt ? `${vnTime(s.lastLoginAt)} ${vnDayMonth(s.lastLoginAt)}` : t("Chưa đăng nhập")}
                </td>
                <td className="border-b border-line px-3 py-2 text-right lg:px-4">
                  <Link href={link(s.id)} className="btn btn-ghost btn-sm no-underline">
                    {t("Sửa")}
                  </Link>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  {q ? t("Không có tài khoản nào khớp “{q}”", { q }) : t("Không có tài khoản nào theo bộ lọc này")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
