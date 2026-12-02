import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { requireStaff } from "@/server/session";
import type { Area } from "@/server/auth";
import { vnTime } from "@/server/time";
import { logout } from "@/app/[lang]/login/actions";
import { Icon } from "./icons";
import { NavToggle } from "./nav-toggle";
import { OfflineBanner, SyncStatus } from "./sync-status";
import { LiveRefresh } from "./live-refresh";
import type { LiveScope } from "@/server/live";
import { db } from "@/server/db";
import { BUG_TYPES, surveyDue, surveyFor } from "@/server/app-feedback";
import { reportBugAction, snoozeSurveyAction, surveyAction } from "@/app/[lang]/survey/actions";
import { ReportBugButton, SurveyNudge } from "./app-feedback";
import { LanguageMenu } from "./language-switch";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";
import { DetailsDismiss } from "@/app/[lang]/_components/details-dismiss";

export const ROLE_LABEL = { KITCHEN: "Bếp", PVP: "Phục vụ phòng", NURSE: "Điều dưỡng", ADMIN: "Quản trị" } as const;

/** Chữ viết tắt trong vòng tròn: "ĐD 07" → "ĐD", "Nguyễn An" → "NA". */
export function initials(name: string): string {
  const words = name.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean);
  if (words.length && /^[\p{Lu}]{2,3}$/u.test(words[0])) return words[0];
  return words
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase("vi"))
    .join("");
}

/**
 * Thanh trên cùng (NV03): tên màn bên trái, chấm đồng bộ và người đăng nhập bên phải.
 * Bên phải từ trái sang: trạng thái đồng bộ, nút Báo sự cố, tài khoản.
 * Chuyển màn nằm ở thanh trái (NV-04); menu avatar chỉ còn thông tin tài khoản, Hồ sơ của tôi, Ngôn ngữ, Đổi mật khẩu, Đăng xuất.
 */
/** live: phạm vi dữ liệu để tự tải lại khi máy khác vừa đổi (server/live.ts); bỏ trống thì không theo dõi. */
/** back: màn tập trung một việc (máy tính bảng): nút ‹ quay lại thay cho menu, nút Báo sự cố chỉ còn biểu tượng. */
export async function StaffBar({
  area = "any",
  title,
  meta,
  live,
  back,
}: {
  area?: Area;
  title?: ReactNode;
  meta?: ReactNode;
  live?: LiveScope[];
  back?: { href: string; label: string };
}) {
  await connection();
  const staff = await requireStaff(area);
  // Mời góp ý định kỳ (không hỏi quản trị, không hỏi khi đang phải đổi mật khẩu).
  const survey = surveyFor(staff.role);
  const askSurvey = !!survey && !staff.mustChangePassword && (await surveyDue(db, { kind: "staff", staffUserId: staff.id, role: staff.role }));
  const t = await getExtracted();
  const locale = await getLocale();
  const unit = title ?? (staff.role === "KITCHEN" ? t("Bếp trung tâm") : staff.role === "PVP" ? t("Phục vụ phòng") : staff.role === "ADMIN" && area === "admin" ? t("Quản trị") : t("Suất ăn nội trú"));
  return (
    <>
    <header className="flex h-16 flex-none items-center justify-between gap-3 border-b border-line bg-surface px-3 sm:gap-4 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        {back ? (
          <Link href={back.href} aria-label={back.label} title={back.label} className="flex size-12 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-line bg-surface text-ink hover:bg-soft">
            <Icon name="left" size={22} />
          </Link>
        ) : (
          <NavToggle />
        )}
        {/* Tên đơn vị (hoặc ô chọn khoa) giữ nguyên, dòng phụ nhường chỗ khi hẹp. */}
        <span className="max-w-[min(55vw,420px)] min-w-0 shrink truncate text-xl font-semibold sm:shrink-0">{unit}</span>
        {meta && <span className="meta num hidden min-w-0 truncate whitespace-nowrap sm:inline">{meta}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <SyncStatus at={vnTime(new Date())} />
        <ReportBugButton action={reportBugAction} types={BUG_TYPES} compact={!!back} />
        <details className="relative">
          <DetailsDismiss />
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2.5 rounded-xl px-1.5 text-base text-muted [&::-webkit-details-marker]:hidden">
            <span className="flex size-9 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary-hover">
              {initials(staff.displayName)}
            </span>
            <span className="hidden flex-col leading-[18px] whitespace-nowrap sm:flex">
              <b className="text-sm text-ink">{staff.displayName}</b>
              <span className="meta">{tr(locale, ROLE_LABEL[staff.role])}</span>
            </span>
            <Icon name="down" size={18} />
          </summary>
          <div className="card absolute top-[calc(100%+8px)] right-0 z-20 flex w-[280px] max-w-[calc(100vw-24px)] flex-col gap-1 p-2 shadow-pop">
            <div className="flex items-center gap-3 px-3 pt-2 pb-1">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary-hover">
                {initials(staff.displayName)}
              </span>
              <span className="flex min-w-0 flex-col">
                <b className="truncate text-base">{staff.displayName}</b>
                <span className="meta truncate">
                  {tr(locale, ROLE_LABEL[staff.role])} · <span className="num">{staff.username}</span>
                </span>
              </span>
            </div>
            <div className="my-1 border-t border-line" />
            <Link href="/account" className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-medium text-ink no-underline hover:bg-soft">
              <span className="shrink-0 text-primary">
                <Icon name="user" size={22} />
              </span>
              {t("Hồ sơ của tôi")}
            </Link>
            <LanguageMenu />
            <Link href="/account/password" className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-medium text-ink no-underline hover:bg-soft">
              <span className="shrink-0 text-primary">
                <Icon name="key" size={22} />
              </span>
              {t("Đổi mật khẩu")}
            </Link>
            <div className="my-1 border-t border-line" />
            <form action={logout}>
              <button
                type="submit"
                className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-base font-semibold text-danger hover:bg-danger-soft"
              >
                <Icon name="exit" size={22} />
                {t("Đăng xuất")}
              </button>
            </form>
          </div>
        </details>
      </div>
    </header>
    <OfflineBanner />
    {/* Luôn gắn khi vai trò có khảo sát: gửi xong trang làm mới, thẻ ẩn nhưng thông báo "Cảm ơn" vẫn còn chỗ hiện. */}
    {survey && <SurveyNudge due={askSurvey} survey={survey} action={surveyAction} snooze={snoozeSurveyAction} />}
    {live?.length ? <LiveRefresh src={`/api/v1/changes?scopes=${live.join(",")}`} /> : null}
    </>
  );
}

/** Khung chờ tải của thanh trên. */
export function StaffBarSkeleton() {
  return (
    <div className="flex h-16 flex-none items-center justify-between border-b border-line bg-surface px-5">
      <div className="skl h-6 w-56" />
      <div className="skl h-9 w-40" />
    </div>
  );
}
