import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { ROLE_LABEL, listDepartments, listStaff } from "@/server/admin";
import { ACTOR_ROLE_LABEL } from "@/server/activity";
import { MY_ACTIVITY_DAYS, listMySessions, myActivity } from "@/server/profile";
import { requireStaff } from "@/server/session";
import { vnDayMonth, vnTime, vnToday } from "@/server/time";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { StaffBarSkeleton, initials } from "@/app/[lang]/_components/staff-bar";
import { AdminShell } from "../../shell";
import { staffCommandAction, updateStaffAction } from "../../actions";
import { ProfileFields, ROLE_TONE, RoleChips, one } from "../fields";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Chi tiết tài khoản · Quản trị") };
}

/**
 * AD01: trang chi tiết một tài khoản. Bên trái: hồ sơ, trạng thái, máy đang đăng nhập, hoạt động gần đây.
 * Bên phải: sửa tên hiển thị, vai trò, họ tên, mã nhân viên, khoa phụ trách; mở khóa, đặt lại mật khẩu, khóa.
 * Nút ‹ trên thanh trên quay về danh sách Tài khoản (giữ bộ lọc qua ?back=).
 */
export default function StaffDetailPage({ params, searchParams }: PageProps<"/[lang]/admin/accounts/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <StaffBarSkeleton />
          <div className="grid gap-4 p-6 lg:grid-cols-2">
            <CardSkeleton rows={5} />
            <CardSkeleton rows={5} />
          </div>
        </>
      }
    >
      <Detail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="meta">{label}</dt>
      <dd className="text-base">{children}</dd>
    </div>
  );
}

async function Detail({ params, searchParams }: Pick<PageProps<"/[lang]/admin/accounts/[id]">, "params" | "searchParams">) {
  await connection();
  const me = await requireStaff("admin");
  const t = await getExtracted();
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  const { id: raw } = await params;
  const sp = await searchParams;
  if (!/^\d+$/.test(raw)) notFound();
  const id = Number(raw);
  const [all, departments, sessions, activity] = await Promise.all([
    listStaff(db),
    listDepartments(db),
    listMySessions(db, { staffId: id }),
    myActivity(db, { staffId: id }),
  ]);
  const sel = all.find((s) => s.id === id);
  if (!sel) notFound();
  // Chỉ nhận đường dẫn về danh sách Tài khoản, không cho chuyển đi nơi khác.
  const backRaw = one(sp.back);
  const back = backRaw && /^\/admin\/accounts(\?[^#]*)?$/.test(backRaw) ? backRaw : "/admin/accounts";
  const deptNames = sel.departmentIds.map((d) => departments.find((x) => x.id === d)?.name).filter(Boolean);
  const none = <span className="text-muted">{t("Chưa có")}</span>;
  const today = vnToday();
  const when = (d: Date) => (vnToday(d) === today ? vnTime(d) : `${vnTime(d)} ${vnDayMonth(d)}`);

  return (
    <AdminShell back={{ href: back, label: t("Về danh sách Tài khoản") }}>
      <div className="mx-auto grid w-full max-w-[1200px] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        {/* Bên trái: thông tin. */}
        <div className="flex min-w-0 flex-col gap-4">
          <div className="card flex flex-wrap items-center gap-4 p-5 sm:p-6">
            <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xl font-bold text-primary-hover">
              {initials(sel.displayName)}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <h1 className="truncate text-2xl font-semibold">{sel.fullName ?? sel.displayName}</h1>
              <span className="meta flex flex-wrap items-center gap-2">
                <span className={`pill bg-ground ${ROLE_TONE[sel.role]}`}>{x(ROLE_LABEL[sel.role])}</span>
                <span className="num">{sel.username}</span>
                {sel.fullName && <span>· {sel.displayName}</span>}
              </span>
            </div>
            {!sel.active ? (
              <span className="pill pill-off">{t("Đã khóa")}</span>
            ) : sel.lockedUntil ? (
              <span className="pill pill-warn">{t("Khóa · sai 5 lần")}</span>
            ) : (
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-ok">
                <Icon name="check" size={18} />
                {t("Hoạt động")}
              </span>
            )}
          </div>

          {!sel.active ? (
            <div className="alert-danger items-center">
              <Icon name="lock" />
              <span className="text-base">{t.rich("<b>Đã khóa</b> · không đăng nhập được", { b: (c) => <b>{c}</b> })}</span>
            </div>
          ) : sel.lockedUntil ? (
            <div className="alert-danger items-center">
              <Icon name="lock" />
              <span className="text-base">
                {t.rich("<b>Tạm khóa</b> vì sai mật khẩu 5 lần · mở lúc {time}", { time: vnTime(sel.lockedUntil), b: (c) => <b>{c}</b> })}
              </span>
            </div>
          ) : null}

          <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-label={t("Thông tin")}>
            <h2 className="text-xl font-semibold">{t("Thông tin")}</h2>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              <Row label={t("Họ tên")}>{sel.fullName ?? none}</Row>
              <Row label={t("Mã nhân viên")}>{sel.employeeCode ? <span className="num">{sel.employeeCode}</span> : none}</Row>
              <Row label={t("Tên hiển thị")}>{sel.displayName}</Row>
              <Row label={t("Số máy lẻ")}>{sel.phoneExt ? <span className="num">{sel.phoneExt}</span> : none}</Row>
              <div className="sm:col-span-2">
                <Row label={t("Khoa phụ trách")}>{deptNames.length ? deptNames.join(", ") : <span className="text-muted">{t("Chưa gán khoa")}</span>}</Row>
              </div>
              <Row label={t("Đăng nhập gần nhất")}>{sel.lastLoginAt ? when(sel.lastLoginAt) : <span className="text-muted">{t("Chưa đăng nhập lần nào")}</span>}</Row>
              <Row label={t("Mật khẩu")}>{sel.mustChangePassword ? <span className="text-d-dtd">{t("đang dùng mật khẩu tạm")}</span> : t("Đã đặt riêng")}</Row>
            </dl>
          </section>

          <section className="card flex flex-col gap-3 p-5 sm:p-6" aria-label={t("Máy đang đăng nhập")}>
            <h2 className="text-xl font-semibold">
              {t("Máy đang đăng nhập")} <span className="meta num">· {sessions.length}</span>
            </h2>
            {sessions.length ? (
              <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
                {sessions.map((s) => (
                  <li key={s.id} className="flex flex-col px-3 py-2.5">
                    <span className="text-base">{x(s.device)}</span>
                    <span className="meta">{t("Đăng nhập {when} · hết hạn {until}", { when: when(s.createdAt), until: when(s.expiresAt) })}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="meta">{t("Không có máy nào đang đăng nhập.")}</p>
            )}
            <p className="meta">{t("Đặt lại mật khẩu hoặc khóa tài khoản thì mọi máy bị đăng xuất.")}</p>
          </section>

          <section className="card flex flex-col gap-3 p-5 sm:p-6" aria-label={t("Hoạt động gần đây")}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold">{t("Hoạt động gần đây")}</h2>
              <span className="meta">{t("{n, plural, other {# ngày}} qua", { n: MY_ACTIVITY_DAYS })}</span>
            </div>
            {activity.length ? (
              <ul className="flex flex-col divide-y divide-line">
                {activity.map((r) => (
                  <li key={r.key} className="flex gap-3 py-2.5">
                    <span className="num w-[88px] flex-none pt-0.5 text-sm text-muted">{when(r.at)}</span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-base">{x(r.summary)}</span>
                      <span className="meta">
                        {x(r.categoryLabel)}
                        {r.roomCode && ` · ${t("Phòng {code}", { code: r.roomCode })}`}
                        {r.actorRole !== sel.role && ACTOR_ROLE_LABEL[r.actorRole] && ` · ${x(ACTOR_ROLE_LABEL[r.actorRole])}`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="meta">{t("Chưa có thao tác nào trong {n, plural, other {# ngày}} qua.", { n: MY_ACTIVITY_DAYS })}</p>
            )}
          </section>
        </div>

        {/* Bên phải: sửa và các thao tác. */}
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-0">
          <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-label={t("Sửa tài khoản")}>
            <h2 className="text-xl font-semibold">{t("Sửa tài khoản")}</h2>
            <ActionForm key={sel.id} action={updateStaffAction} className="flex flex-col gap-4">
              <input type="hidden" name="id" value={sel.id} />
              <label className="flex flex-col gap-1.5">
                <span className="text-base font-semibold">{t("Tên hiển thị")}</span>
                <input name="displayName" required minLength={2} maxLength={40} defaultValue={sel.displayName} className="inp" />
                <FieldMessage name="displayName" />
                <span className="meta">{t("Mã nhân viên hoặc tên viết tắt, hiện ở thanh trên và lịch sử phiếu")}</span>
              </label>
              <RoleChips value={sel.role} />
              <ProfileFields value={sel} departments={departments} />
              <SubmitButton className="w-full">{t("Lưu thay đổi")}</SubmitButton>
            </ActionForm>
          </section>

          <section className="card flex flex-col gap-2 p-5 sm:p-6" aria-label={t("Thao tác")}>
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
          </section>
        </div>
      </div>
    </AdminShell>
  );
}
