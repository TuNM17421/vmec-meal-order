// Trạng thái chung (ST01): khung xương khi đang tải, danh sách trống.
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { useExtracted } from "next-intl";

export function CardSkeleton({ rows = 2 }: { rows?: number }) {
  const t = useExtracted();
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label={t("Đang tải")}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="card flex flex-col gap-2.5 p-4">
          <div className="skl h-[22px] w-2/5" />
          <div className="skl h-4 w-4/5" />
          {i === 0 && <div className="skl h-12 w-full" />}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon = "check", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2.5 px-5 py-8 text-center">
      <span className="text-muted">
        <Icon name={icon} size={40} />
      </span>
      <b className="text-lg">{title}</b>
      {children && <span className="meta">{children}</span>}
    </div>
  );
}
