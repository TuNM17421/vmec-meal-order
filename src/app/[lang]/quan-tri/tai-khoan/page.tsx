import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { StaffRole } from "@prisma/client";
import { db } from "@/server/db";
import { ROLE_LABEL, listStaff } from "@/server/admin";
import { requireStaff } from "@/server/session";
import { vnDayMonth, vnTime } from "@/server/time";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { StaffBarSkeleton } from "@/app/[lang]/_components/staff-bar";
import { AdminShell } from "../shell";
import { createStaffAction, staffCommandAction, updateStaffAction } from "../actions";

export const metadata: Metadata = { title: "Tài khoản · Quản trị" };

/** AD01: tài khoản nhân viên. Thêm, sửa vai trò, mở khóa, đặt lại mật khẩu, khóa. */
export default function StaffPage({ searchParams }: PageProps<"/[lang]/quan-tri/tai-khoan">) {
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

function RoleChips({ value }: { value?: StaffRole }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-[15px] font-semibold">Vai trò</legend>
      <div className="grid grid-cols-2 gap-2">
        {ROLES.map((r) => (
          <label key={r} className="chip min-h-11 justify-center">
            <input type="radio" name="role" value={r} defaultChecked={r === value} required className="sr-only" />
            {ROLE_LABEL[r]}
          </label>
        ))}
      </div>
      <FieldMessage name="role" />
    </fieldset>
  );
}

async function Staff({ searchParams }: Pick<PageProps<"/[lang]/quan-tri/tai-khoan">, "searchParams">) {
  await connection();
  const me = await requireStaff("admin");
  const sp = await searchParams;
  const q = (one(sp.q) ?? "").trim().toLowerCase();
  const all = await listStaff(db);
  const loc = (["tam-khoa", "da-khoa"] as const).find((x) => x === one(sp.loc));
  const vai = ROLES.find((r) => r === one(sp.vai));
  const rows = all.filter(
    (s) =>
      (!q || s.username.includes(q) || s.displayName.toLowerCase().includes(q)) &&
      (!vai || s.role === vai) &&
      (loc === "tam-khoa" ? s.active && !!s.lockedUntil : loc === "da-khoa" ? !s.active : true),
  );
  const sel = all.find((s) => String(s.id) === one(sp.id));
  const adding = one(sp.moi) === "1";
  // Giữ bộ lọc khi mở, đóng khung sửa.
  const keep = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ q: q || undefined, loc, vai, ...extra })) if (v) p.set(k, v);
    const str = p.toString();
    return `/quan-tri/tai-khoan${str ? `?${str}` : ""}`;
  };
  const close = keep({});
  const link = (id: number) => keep({ id: String(id) });
  const counts = { all: all.length, locked: all.filter((s) => s.active && s.lockedUntil).length, off: all.filter((s) => !s.active).length };
  // Màn dọc (dưới 1024px): khung thêm, sửa thành tấm trượt từ dưới lên, che trên bảng; bấm nền mờ để đóng.
  const sheet =
    "fixed inset-x-0 bottom-0 z-40 max-h-[88dvh] overflow-y-auto rounded-t-[20px] shadow-[0_-12px_32px_rgba(28,42,56,.25)] lg:static lg:z-auto lg:max-h-none lg:overflow-visible lg:rounded-none lg:shadow-none";
  const backdrop = (
    <Link href={close} aria-label="Đóng" className="fixed inset-0 z-30 bg-[rgba(28,42,56,.45)] lg:hidden" />
  );

  const aside = adding ? (
    <>
    {backdrop}
    <aside className={`flex w-full flex-none flex-col gap-4 border-t border-line bg-surface px-6 py-5 lg:w-[400px] lg:border-t-0 lg:border-l ${sheet}`}>
      <span aria-hidden className="h-[5px] w-11 self-center rounded bg-line lg:hidden" />
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Thêm tài khoản</h2>
        <Link href={close} aria-label="Đóng" className="flex size-11 items-center justify-center rounded-xl text-ink">
          <Icon name="close" />
        </Link>
      </div>
      <ActionForm action={createStaffAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold">Tên đăng nhập</span>
          <input
            name="username"
            required
            minLength={3}
            maxLength={32}
            pattern="[A-Za-z0-9._\-]+"
            title="Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm hoặc gạch"
            autoComplete="off"
            placeholder="vd. pvp05"
            className="inp"
          />
          <FieldMessage name="username" />
          <span className="meta">Chữ không dấu, số, dấu chấm hoặc gạch</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold">Tên hiển thị</span>
          <input name="displayName" required minLength={2} maxLength={40} placeholder="vd. PVP 05" className="inp" />
          <FieldMessage name="displayName" />
          <span className="meta">Mã nhân viên hoặc tên viết tắt, hiện ở thanh trên và lịch sử phiếu</span>
        </label>
        <RoleChips />
        <SubmitButton className="w-full">Tạo tài khoản</SubmitButton>
        <p className="meta">Hệ thống sinh mật khẩu tạm và chỉ hiện một lần sau khi tạo. Lần đăng nhập đầu, người dùng phải đổi mật khẩu.</p>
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
        <Link href={close} aria-label="Đóng" className="flex size-11 items-center justify-center rounded-xl text-ink">
          <Icon name="close" />
        </Link>
      </div>
      {!sel.active ? (
        <div className="alert-danger items-center">
          <Icon name="lock" />
          <span className="text-[15px]">
            <b>Đã khóa</b> · không đăng nhập được
          </span>
        </div>
      ) : sel.lockedUntil ? (
        <div className="alert-danger items-center">
          <Icon name="lock" />
          <span className="text-[15px]">
            <b>Tạm khóa</b> vì sai mật khẩu 5 lần · mở lúc {vnTime(sel.lockedUntil)}
          </span>
        </div>
      ) : null}
      <span className="meta">
        {sel.lastLoginAt ? `Đăng nhập gần nhất ${vnTime(sel.lastLoginAt)} ${vnDayMonth(sel.lastLoginAt)}` : "Chưa đăng nhập lần nào"}
        {sel.mustChangePassword && " · đang dùng mật khẩu tạm"}
      </span>
      <ActionForm key={sel.id} action={updateStaffAction} className="flex flex-col gap-4">
        <input type="hidden" name="id" value={sel.id} />
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold">Tên hiển thị</span>
          <input name="displayName" required minLength={2} maxLength={40} defaultValue={sel.displayName} className="inp" />
          <FieldMessage name="displayName" />
        </label>
        <RoleChips value={sel.role} />
        <SubmitButton className="w-full">Lưu thay đổi</SubmitButton>
      </ActionForm>
      <div className="mt-auto flex flex-col gap-2 border-t border-line pt-4">
        {sel.lockedUntil && sel.active && (
          <ActionForm action={staffCommandAction}>
            <input type="hidden" name="id" value={sel.id} />
            <input type="hidden" name="cmd" value="unlock" />
            <SubmitButton className="w-full">Mở khóa ngay</SubmitButton>
          </ActionForm>
        )}
        <ActionForm
          action={staffCommandAction}
          confirm={{
            title: `Đặt lại mật khẩu ${sel.username}?`,
            body: <p className="text-[15px]">Mật khẩu cũ hết dùng được, các máy đang đăng nhập bằng tài khoản này bị đăng xuất.</p>,
            confirmLabel: "Đặt lại",
            danger: false,
            note: "Mật khẩu tạm chỉ hiện một lần.",
          }}
        >
          <input type="hidden" name="id" value={sel.id} />
          <input type="hidden" name="cmd" value="reset" />
          <SubmitButton variant="secondary" className="w-full" pendingText="Đang đặt lại…">
            <Icon name="key" size={22} />
            Đặt lại mật khẩu
          </SubmitButton>
        </ActionForm>
        {sel.id !== me.id &&
          (sel.active ? (
            <ActionForm
              action={staffCommandAction}
              confirm={{
                title: `Khóa tài khoản ${sel.username}?`,
                body: <p className="text-[15px]">Dùng khi nhân viên nghỉ việc hoặc mất máy. Mọi máy đang đăng nhập bị đăng xuất ngay.</p>,
                confirmLabel: "Khóa tài khoản",
                note: "Mở lại được bất cứ lúc nào.",
              }}
            >
              <input type="hidden" name="id" value={sel.id} />
              <input type="hidden" name="cmd" value="lock" />
              <SubmitButton variant="secondary" className="w-full !text-danger" pendingText="Đang khóa…">
                Khóa tài khoản
              </SubmitButton>
            </ActionForm>
          ) : (
            <ActionForm action={staffCommandAction}>
              <input type="hidden" name="id" value={sel.id} />
              <input type="hidden" name="cmd" value="activate" />
              <SubmitButton className="w-full">Mở lại tài khoản</SubmitButton>
            </ActionForm>
          ))}
      </div>
    </aside>
    </>
  ) : undefined;

  return (
    <AdminShell aside={aside}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[26px] font-semibold">
          Tài khoản <span className="meta num">· {all.length}</span>
        </h1>
        <div className="flex flex-wrap gap-2.5">
          <form action="/quan-tri/tai-khoan" className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted">
              <Icon name="search" size={20} />
            </span>
            <input name="q" type="search" defaultValue={q} placeholder="Tìm tài khoản" aria-label="Tìm tài khoản" className="inp min-h-12 w-60 pl-11" />
          </form>
          <Link href={keep({ moi: "1" })} className="btn btn-pri min-h-12 no-underline">
            <Icon name="plus" size={22} />
            Thêm tài khoản
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2" aria-label="Lọc tài khoản">
        {(
          [
            [undefined, `Tất cả · ${counts.all}`],
            ["tam-khoa", `Đang tạm khóa · ${counts.locked}`],
            ["da-khoa", `Đã khóa · ${counts.off}`],
          ] as const
        ).map(([v, label]) => (
          <Link key={label} href={keep({ loc: v, id: undefined })} aria-current={loc === v ? "true" : undefined} className={`chip min-h-11 no-underline ${loc === v ? "on" : ""}`}>
            {label}
          </Link>
        ))}
        <span aria-hidden className="mx-1 h-6 border-l border-line" />
        <Link href={keep({ vai: undefined })} aria-current={!vai ? "true" : undefined} className={`chip min-h-11 no-underline ${!vai ? "on" : ""}`}>
          Mọi vai trò
        </Link>
        {ROLES.map((r) => (
          <Link key={r} href={keep({ vai: r })} aria-current={vai === r ? "true" : undefined} className={`chip min-h-11 no-underline ${vai === r ? "on" : ""}`}>
            {ROLE_LABEL[r]}
          </Link>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="num w-full border-collapse text-[15px]">
          <thead>
            <tr className="text-left text-[13px] text-muted">
              <th className="border-b border-line px-4 py-2.5 font-semibold">Tên đăng nhập</th>
              <th className="border-b border-line px-4 py-2.5 font-semibold">Tên hiển thị</th>
              <th className="border-b border-line px-4 py-2.5 font-semibold">Vai trò</th>
              <th className="border-b border-line px-4 py-2.5 font-semibold">Trạng thái</th>
              <th className="border-b border-line px-4 py-2.5 font-semibold">Đăng nhập gần nhất</th>
              <th className="border-b border-line px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} className={s.id === sel?.id ? "bg-primary-soft" : ""}>
                <td className="border-b border-line px-4 py-3 font-semibold">{s.username}</td>
                <td className="border-b border-line px-4 py-3">{s.displayName}</td>
                <td className="border-b border-line px-4 py-3">
                  <span className={`pill bg-ground ${ROLE_TONE[s.role]}`}>{ROLE_LABEL[s.role]}</span>
                </td>
                <td className="border-b border-line px-4 py-3">
                  {!s.active ? (
                    <span className="pill pill-off">Đã khóa</span>
                  ) : s.lockedUntil ? (
                    <span className="pill pill-warn">Khóa · sai 5 lần</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-ok">
                      <Icon name="check" size={18} />
                      Hoạt động
                    </span>
                  )}
                </td>
                <td className="border-b border-line px-4 py-3 whitespace-nowrap text-muted">
                  {s.lastLoginAt ? `${vnTime(s.lastLoginAt)} ${vnDayMonth(s.lastLoginAt)}` : "Chưa đăng nhập"}
                </td>
                <td className="border-b border-line px-4 py-2 text-right">
                  <Link href={link(s.id)} className="btn btn-ghost btn-sm no-underline">
                    Sửa
                  </Link>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  {q ? `Không có tài khoản nào khớp “${q}”` : "Không có tài khoản nào theo bộ lọc này"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
