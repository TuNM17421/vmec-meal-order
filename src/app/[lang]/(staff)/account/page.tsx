import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { db } from "@/server/db";
import { ROLE_LABEL } from "@/server/admin";
import { ACTOR_ROLE_LABEL } from "@/server/activity";
import { MY_ACTIVITY_DAYS, getProfile, listMySessions, myActivity } from "@/server/profile";
import { readSessionToken, requireStaff } from "@/server/session";
import { vnDayMonth, vnTime, vnToday } from "@/server/time";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { CardSkeleton } from "@/app/[lang]/_components/states";
import { StaffBar, StaffBarSkeleton, initials } from "@/app/[lang]/_components/staff-bar";
import { LanguageMenu } from "@/app/[lang]/_components/language-switch";
import { deptTitle } from "@/app/[lang]/_components/dept";
import { savePhoneExtAction, signOutSessionsAction } from "./actions";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Hồ sơ của tôi · Suất ăn nội trú") };
}

/** Hồ sơ của tôi: mở từ menu avatar, cho mọi vai trò. Thông tin tài khoản, bảo mật và phiên đăng nhập, hoạt động gần đây. */
export default async function ProfilePage() {
  const t = await getExtracted();
  return (
    <>
      <Suspense fallback={<StaffBarSkeleton />}>
        <StaffBar title={t("Hồ sơ của tôi")} />
      </Suspense>
      <main className="flex flex-1 justify-center overflow-y-auto px-4 py-6 sm:px-6">
        <Suspense
          fallback={
            <div className="flex w-full max-w-[960px] flex-col gap-4">
              <CardSkeleton rows={3} />
              <CardSkeleton rows={4} />
            </div>
          }
        >
          <Body />
        </Suspense>
      </main>
    </>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="meta">{label}</dt>
      <dd className="text-base">{children}</dd>
    </div>
  );
}

async function Body() {
  await connection();
  const me = await requireStaff();
  const t = await getExtracted();
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  const token = await readSessionToken();
  const [p, sessions, activity] = await Promise.all([
    getProfile(db, me.id),
    listMySessions(db, { staffId: me.id, currentToken: token }),
    myActivity(db, { staffId: me.id }),
  ]);
  const others = sessions.filter((s) => !s.current);
  const none = <span className="text-muted">{t("Chưa có")}</span>;
  const today = vnToday();
  const when = (d: Date) => (vnToday(d) === today ? vnTime(d) : `${vnTime(d)} ${vnDayMonth(d)}`);

  return (
    <div className="flex w-full max-w-[960px] flex-col gap-4 self-start">
      {/* Đầu trang: vòng tên viết tắt, tên hiển thị, vai trò, khoa phụ trách. */}
      <div className="card flex flex-wrap items-center gap-4 p-5 sm:p-6">
        <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xl font-bold text-primary-hover">
          {initials(p.displayName)}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="truncate text-2xl font-semibold">{p.fullName ?? p.displayName}</h1>
          <span className="meta">
            {[p.fullName ? p.displayName : null, x(ROLE_LABEL[p.role]), p.username].filter(Boolean).join(" · ")}
          </span>
        </div>
        {p.departments.length > 0 && (
          <div className="flex flex-wrap gap-2" aria-label={t("Khoa phụ trách")}>
            {p.departments.map((d) => (
              <span key={d.id} className="pill bg-ground text-ink">
                {deptTitle(d, locale)}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("Thông tin")}>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label={t("Họ tên")}>{p.fullName ?? none}</Field>
            <Field label={t("Mã nhân viên")}>{p.employeeCode ? <span className="num">{p.employeeCode}</span> : none}</Field>
            <Field label={t("Tên hiển thị")}>{p.displayName}</Field>
            <Field label={t("Vai trò")}>{x(ROLE_LABEL[p.role])}</Field>
            <div className="sm:col-span-2">
              <Field label={t("Khoa phụ trách")}>
                {p.departments.length ? p.departments.map((d) => d.name).join(", ") : <span className="text-muted">{t("Chưa gán khoa")}</span>}
              </Field>
            </div>
          </dl>
          <p className="meta flex items-start gap-2 rounded-xl bg-soft px-3 py-2.5">
            <span className="shrink-0 pt-0.5">
              <Icon name="lock" size={16} />
            </span>
            {t("Họ tên, mã nhân viên, tên hiển thị, vai trò và khoa phụ trách do quản trị sửa. Cần đổi thì báo quản trị.")}
          </p>
          <ActionForm action={savePhoneExtAction} className="flex flex-col gap-1.5 border-t border-line pt-4">
            <label htmlFor="phoneExt" className="text-base font-semibold">
              {t("Số máy lẻ")}
            </label>
            <div className="flex gap-2">
              <input
                id="phoneExt"
                name="phoneExt"
                inputMode="tel"
                maxLength={20}
                pattern="[0-9 .+\-]{2,20}"
                title={t("Số máy lẻ chỉ gồm số, 2 đến 20 ký tự")}
                defaultValue={p.phoneExt ?? ""}
                placeholder={t("vd. {x}", { x: "2315" })}
                className="inp num min-w-0 flex-1"
              />
              <SubmitButton variant="secondary">{t("Lưu")}</SubmitButton>
            </div>
            <FieldMessage name="phoneExt" />
            <span className="meta">{t("Để bếp và khoa gọi khi cần. Bỏ trống rồi lưu là xóa.")}</span>
          </ActionForm>
        </Section>

        <Section title={t("Bảo mật")}>
          <div className="flex flex-col divide-y divide-line">
            <div className="flex items-center justify-between gap-3 pb-3">
              <span className="flex flex-col">
                <span className="text-base font-semibold">{t("Mật khẩu")}</span>
                <span className="meta">{t("Đổi mật khẩu thì các máy khác bị đăng xuất.")}</span>
              </span>
              <Link href="/account/password" className="btn btn-ghost btn-sm shrink-0 no-underline">
                <Icon name="key" size={20} />
                {t("Đổi mật khẩu")}
              </Link>
            </div>
            <div className="py-1">
              <LanguageMenu />
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-line pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold">{t("Máy đang đăng nhập")}</h3>
              <span className="meta">{p.lastLoginAt ? t("Đăng nhập gần nhất {when}", { when: when(p.lastLoginAt) }) : null}</span>
            </div>
            <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
              {sessions.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="shrink-0 text-muted">
                    <Icon name={/iPhone|Điện thoại/.test(s.device) ? "user" : "grid"} size={20} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-center gap-2 text-base">
                      {x(s.device)}
                      {s.current && <span className="pill pill-todo">{t("Máy này")}</span>}
                    </span>
                    <span className="meta">{t("Đăng nhập {when} · hết hạn {until}", { when: when(s.createdAt), until: when(s.expiresAt) })}</span>
                  </span>
                  {!s.current && (
                    <ActionForm action={signOutSessionsAction}>
                      <input type="hidden" name="sessionId" value={s.id} />
                      <SubmitButton variant="secondary" className="btn-sm" pendingText={t("Đang đăng xuất…")}>
                        {t("Đăng xuất")}
                      </SubmitButton>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
            {others.length > 0 ? (
              <ActionForm
                action={signOutSessionsAction}
                confirm={{
                  title: t("Đăng xuất {n, plural, other {# máy}} khác?", { n: others.length }),
                  body: <p className="text-base">{t("Dùng khi quên đăng xuất trên máy chung hoặc mất máy. Máy đang dùng vẫn giữ đăng nhập.")}</p>,
                  confirmLabel: t("Đăng xuất máy khác"),
                  note: t("Máy bị đăng xuất phải đăng nhập lại bằng mật khẩu."),
                }}
              >
                <SubmitButton variant="secondary" className="w-full !text-danger" pendingText={t("Đang đăng xuất…")}>
                  <Icon name="exit" size={20} />
                  {t("Đăng xuất mọi máy khác")}
                </SubmitButton>
              </ActionForm>
            ) : (
              <span className="meta">{t("Chỉ có máy này đang đăng nhập.")}</span>
            )}
          </div>
        </Section>
      </div>

      <Section title={t("Hoạt động gần đây")} aside={<span className="meta">{t("{n, plural, other {# ngày}} qua", { n: MY_ACTIVITY_DAYS })}</span>}>
        {activity.length ? (
          <ul className="flex flex-col divide-y divide-line">
            {activity.map((r) => (
              <li key={r.key} className="flex gap-3 py-2.5">
                <span className="num w-[88px] flex-none pt-0.5 text-sm text-muted">
                  {when(r.at)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-base">{x(r.summary)}</span>
                  <span className="meta">
                    {x(r.categoryLabel)}
                    {r.roomCode && ` · ${t("Phòng {code}", { code: r.roomCode })}`}
                    {r.actorRole !== p.role && ACTOR_ROLE_LABEL[r.actorRole] && ` · ${x(ACTOR_ROLE_LABEL[r.actorRole])}`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="meta">{t("Chưa có thao tác nào trong {n, plural, other {# ngày}} qua.", { n: MY_ACTIVITY_DAYS })}</p>
        )}
      </Section>
    </div>
  );
}
