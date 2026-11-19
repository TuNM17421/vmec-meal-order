import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { useExtracted } from "next-intl";

/** Khung chung cho trang lỗi và trang không tìm thấy: biểu tượng, tiêu đề, lời giải thích, nút Về trang chủ. */
export function StatusPage({ icon, title, children, action }: { icon: IconName; title: string; children: ReactNode; action?: ReactNode }) {
  const t = useExtracted();
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="card flex w-[480px] max-w-full flex-col items-center gap-4 p-8 text-center">
        <span className="flex size-16 items-center justify-center rounded-full bg-primary-soft text-primary">
          <Icon name={icon} size={34} />
        </span>
        <h1 className="text-[24px] font-semibold">{title}</h1>
        <div className="text-[16px] text-muted">{children}</div>
        <div className="flex w-full flex-wrap justify-center gap-3 pt-1">
          {action}
          <Link href="/" className="btn btn-pri min-h-12 no-underline">
            <Icon name="home" size={20} />
            {t("Về trang chủ")}
          </Link>
        </div>
      </div>
    </main>
  );
}
