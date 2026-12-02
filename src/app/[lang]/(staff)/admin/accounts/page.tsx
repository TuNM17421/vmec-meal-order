import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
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
import { createStaffAction } from "../actions";
import { ProfileFields, ROLES, ROLE_TONE, RoleChips, one } from "./fields";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Tài khoản · Quản trị") };
}

/** AD01: danh sách tài khoản nhân viên và form thêm. Sửa, mở khóa, đặt lại mật khẩu, khóa ở trang chi tiết ([id]). */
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

async function Staff({ searchParams }: Pick<PageProps<"/[lang]/admin/accounts">, "searchParams">) {
  await connection();
  await requireStaff("admin");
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
  // Đường dẫn cũ ?id= (vd. sau khi tạo tài khoản): sang trang chi tiết.
  const oldId = one(sp.id);
  if (oldId && /^\d+$/.test(oldId)) redirect(`/admin/accounts/${oldId}`);
  const adding = one(sp.create) === "1";
  // Giữ bộ lọc khi mở, đóng khung sửa.
  const keep = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: q || undefined, filter: loc, role: vai, ...extra })) if (v) p.set(k, v);
    const str = p.toString();
    return `/admin/accounts${str ? `?${str}` : ""}`;
  };
  const close = keep({});
  // Trang chi tiết nhận lại đường dẫn danh sách (kèm bộ lọc) để nút quay lại về đúng chỗ.
  const link = (id: number) => (close === "/admin/accounts" ? `/admin/accounts/${id}` : `/admin/accounts/${id}?back=${encodeURIComponent(close)}`);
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
              <tr key={s.id}>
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
