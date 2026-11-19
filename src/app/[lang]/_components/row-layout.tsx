import type { ReactNode } from "react";

/**
 * Hàng chống tràn: text bên trái co lại và cắt bằng "…", phần bên phải (badge, nút, số tiền) giữ nguyên cỡ,
 * không bao giờ bị đẩy xuống dòng. Badge nhiều hơn `maxBadges` thì gộp thành "+N".
 */
export function RowLayout({
  lead,
  title,
  meta,
  badges = [],
  maxBadges = 2,
  right,
  clampTitle = 1,
  className,
}: {
  /** Phần cố định đầu hàng, ví dụ số phòng. */
  lead?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  badges?: ReactNode[];
  maxBadges?: number;
  right?: ReactNode;
  /** 1: một dòng cắt "…"; 2: tối đa 2 dòng (tên món). */
  clampTitle?: 1 | 2;
  className?: string;
}) {
  const t = typeof title === "string" ? title : undefined;
  const m = typeof meta === "string" ? meta : undefined;
  return (
    <div className={`flex items-center gap-3 ${className ?? ""}`}>
      {lead != null && <div className="shrink-0">{lead}</div>}
      <div className="min-w-0 flex-1">
        <div className={`font-semibold ${clampTitle === 2 ? "line-clamp-2 break-words" : "truncate"}`} title={t}>
          {title}
        </div>
        {meta != null && (
          <div className="meta truncate" title={m}>
            {meta}
          </div>
        )}
      </div>
      {(badges.length > 0 || right != null) && (
        <div className="flex max-w-[50%] shrink-0 items-center gap-2 whitespace-nowrap">
          {badges.slice(0, maxBadges)}
          {badges.length > maxBadges && <span className="pill pill-lock">+{badges.length - maxBadges}</span>}
          {right}
        </div>
      )}
    </div>
  );
}
