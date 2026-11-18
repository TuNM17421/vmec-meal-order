import type { ReactNode } from "react";

/**
 * Mở và đóng một khối (chi tiết, ô ghi chú, cảnh báo) bằng CSS thuần: grid 0fr → 1fr, 220 ms,
 * chạy trên mọi trình duyệt, không cần biết trước chiều cao. Tắt khi người dùng bật giảm chuyển động.
 * Khi đóng, nội dung vẫn nằm trong DOM nhưng bị ẩn với trình đọc màn hình và không bấm được.
 * Nằm trong cột có gap thì truyền gap (px) để lúc đóng không để lại khoảng trống thừa.
 */
export function Collapse({ open, children, className, gap = 0 }: { open: boolean; children: ReactNode; className?: string; gap?: number }) {
  return (
    <div
      className={`grid transition-[grid-template-rows,opacity,margin] duration-[220ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none ${className ?? ""}`}
      style={{ gridTemplateRows: open ? "1fr" : "0fr", opacity: open ? 1 : 0, marginTop: open ? 0 : -gap }}
      aria-hidden={!open}
      inert={!open}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
