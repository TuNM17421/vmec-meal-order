import Link from "next/link";
import type { ReactNode } from "react";
import { useExtracted, useLocale } from "next-intl";
import { Icon } from "@/app/[lang]/_components/icons";
import { LanguageFlip } from "@/app/[lang]/_components/language-switch";
import { DietBadge } from "@/app/[lang]/_components/diet";
import { vnDayMonth, vnTime } from "@/server/time";
import type { PatientContext } from "@/server/patient";

/** Khung điện thoại: rộng tối đa 480px, giữa màn khi mở trên máy lớn. */
export function PatientShell({ children }: { children: ReactNode }) {
  return <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-ground">{children}</div>;
}

/** Thanh trên của trang người nhà (BN): nút trái (logo hoặc quay lại), tiêu đề, dòng phòng và chế độ ăn, nút phải. Nhãn người bệnh hiện ở đầu màn tổng quan. */
export function PatientHeader({
  title,
  roomCode,
  patient,
  back,
  backIcon = "left",
  right,
}: {
  title: string;
  roomCode?: string;
  patient?: PatientContext;
  back?: string;
  backIcon?: "left" | "close";
  right?: ReactNode;
}) {
  const t = useExtracted();
  return (
    <header className="sticky top-0 z-10 grid h-16 flex-none grid-cols-[48px_minmax(0,1fr)_48px] items-center gap-2 border-b border-line bg-surface px-3">
      {back ? (
        <Link href={back} aria-label={backIcon === "close" ? t("Đóng") : t("Quay lại")} className="flex size-12 items-center justify-center rounded-xl text-ink">
          <Icon name={backIcon} />
        </Link>
      ) : (
        <span aria-hidden className="flex size-12 items-center justify-center text-primary">
          <Icon name="logo" />
        </span>
      )}
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-[17px] font-semibold">{title}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
          <span className="whitespace-nowrap">{t("Phòng {code}", { code: patient?.roomCode ?? roomCode ?? "" })}</span>
          {patient && <DietBadge code={patient.dietCode} name={patient.dietName} shrink />}
        </span>
      </div>
      {right ?? <LanguageFlip />}
    </header>
  );
}

/** "40.000 đ" (tiếng Anh: "40,000 VND"). */
export function vnd(n: number, locale?: string) {
  return locale === "en" ? `${n.toLocaleString("en-US")} VND` : `${n.toLocaleString("vi-VN")} đ`;
}

/** vnd() theo ngôn ngữ đang dùng. */
export function useVnd() {
  const locale = useLocale();
  return (n: number) => vnd(n, locale);
}

/** Giờ chốt: "09:00" nếu là hôm nay, "20:00 10/11" nếu khác ngày. */
export function cutoffLabel(at: Date, now: Date = new Date()) {
  return vnDayMonth(at) === vnDayMonth(now) ? vnTime(at) : `${vnTime(at)} ${vnDayMonth(at)}`;
}

/** Màn báo trạng thái giữa màn (phòng trống, bị khóa, QR sai). */
export function StatusScreen({
  icon,
  tone = "muted",
  title,
  children,
  footer,
}: {
  icon: "lock" | "bed" | "warn" | "check";
  tone?: "muted" | "danger" | "ok";
  title: string;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <span
          aria-hidden
          className={`flex size-[88px] items-center justify-center rounded-full ${tone === "danger" ? "bg-danger-soft text-danger" : tone === "ok" ? "bg-ok-soft text-ok" : "bg-soft text-muted"}`}
        >
          <Icon name={icon} size={44} />
        </span>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {children}
      </main>
      {footer && <footer className="flex flex-none flex-col gap-2 bg-surface px-5 py-4 shadow-[0_-2px_8px_rgba(28,42,56,.06)]">{footer}</footer>}
    </>
  );
}
