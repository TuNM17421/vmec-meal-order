import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import type { StaffRole } from "@prisma/client";
import { db } from "@/server/db";
import { ROLE_LABEL, listStaff } from "@/server/admin";
import { requireStaff } from "@/server/session";
import { vnDayMonth, vnTime } from "@/server/time";
import { ActionForm, SubmitButton } from "@/app/_components/action-form";
import { Icon } from "@/app/_components/icons";
import { CardSkeleton } from "@/app/_components/states";
import { StaffBarSkeleton } from "@/app/_components/staff-bar";
import { AdminShell } from "../shell";
import { createStaffAction, staffCommandAction, updateStaffAction } from "../actions";

export const metadata: Metadata = { title: "Tài khoản · Quản trị" };

/** AD01: tài khoản nhân viên. Thêm, sửa vai trò, mở khóa, đặt lại mật khẩu, khóa. */
export default function StaffPage({ searchParams }: PageProps<"/quan-tri/tai-khoan">) {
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
      <div className="flex flex-wrap gap-2">
        {ROLES.map((r) => (
          <label key={r} className="chip min-h-11">
            <input type="radio" name="role" value={r} defaultChecked={r === value} required className="sr-only" />
            {ROLE_LABEL[r]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

async function Staff({ searchParams }: Pick<PageProps<"/quan-tri/tai-khoan">, "searchParams">) {
  await connection();
  const me = await requireStaff("admin");
  const sp = await searchParams;
  const q = (one(sp.q) ?? "").trim().toLowerCase();
  const all = await listStaff(db);
  const rows = q ? all.filter((s) => s.username.includes(q) || s.displayName.toLowerCase().includes(q)) : all;
  const sel = all.find((s) => String(s.id) === one(sp.id));
  const adding = one(sp.moi) === "1";
  const close = `/quan-tri/tai-khoan${q ? `?q=${encodeURIComponent(q)}` : ""}`;
  const link = (id: number) => `/quan-tri/tai-khoan?id=${id}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  const aside = adding ? (
    <aside className="flex w-full flex-none flex-col gap-4 border-t border-line bg-surface px-6 py-5 lg:w-[400px] lg:border-t-0 lg:border-l">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Thêm tài khoản</h2>
        <Link href={close} aria-label="Đóng" className="flex size-11 items-center justify-center rounded-xl text-ink">
          <Icon name="close" />
        </Link>
      </div>
      <ActionForm action={createStaffAction} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold">Tên đăng nhập</span>
          <input name="username" required minLength={3} maxLength={32} pattern="[A-Za-z0-9._\-]+" autoComplete="off" placeholder="vd. pvp05" className="inp" />
          <span className="meta">Chữ không dấu, số, dấu chấm hoặc gạch</span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold">Tên hiển thị</span>
          <input name="displayName" required minLength={2} maxLength={40} placeholder="vd. PVP 05" className="inp" />
          <span className="meta">Mã nhân viên hoặc tên viết tắt, hiện ở thanh trên và lịch sử phiếu</span>
        </label>
        <RoleChips />
        <SubmitButton className="w-full">Tạo tài khoản</SubmitButton>
        <p className="meta">Hệ thống sinh mật khẩu tạm và chỉ hiện một lần sau khi tạo.</p>
      </ActionForm>
    </aside>
  ) : sel ? (
    <aside className="flex w-full flex-none flex-col gap-4 border-t border-line bg-surface px-6 py-5 lg:w-[400px] lg:border-t-0 lg:border-l">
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
      </span>
      <ActionForm key={sel.id} action={updateStaffAction} className="flex flex-col gap-4">
        <input type="hidden" name="id" value={sel.id} />
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold">Tên hiển thị</span>
          <input name="displayName" required minLength={2} maxLength={40} defaultValue={sel.displayName} className="inp" />
        </label>
        <RoleChips value={sel.role} />
        <SubmitButton variant="secondary" className="w-full">
          Lưu thay đổi
        </SubmitButton>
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
  ) : undefined;

  return (
    <AdminShell active="tai-khoan" aside={aside}>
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
          <Link href="/quan-tri/tai-khoan?moi=1" className="btn btn-pri min-h-12 no-underline">
            <Icon name="plus" size={22} />
            Thêm tài khoản
          </Link>
        </div>
      </div>
      <div className="card overflow-x-auto">
        <table className="num w-full border-collapse text-[15px]">
          <thead>
            <tr className="text-left text-[13px] text-muted">
              <th className="border-b border-line px-4 py-2.5 font-semibold">Tên đăng nhập</th>
              <th className="border-b border-line px-4 py-2.5 font-semibold">Tên hiển thị</th>
              <th className="border-b border-line px-4 py-2.5 font-semibold">Vai trò</th>
              <th className="border-b border-line px-4 py-2.5 font-semibold">Trạng thái</th>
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
                    <span className="inline-flex items-center gap-1 text-ok">
                      <Icon name="check" size={18} />
                      Hoạt động
                    </span>
                  )}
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
                <td colSpan={5} className="px-4 py-8 text-center text-muted">
                  Không có tài khoản nào khớp “{q}”
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
