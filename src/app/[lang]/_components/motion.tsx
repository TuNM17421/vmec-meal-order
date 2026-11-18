"use client";

import type { ReactNode } from "react";
import { LayoutGroup, MotionConfig, motion } from "motion/react";
import { useAutoAnimate } from "@formkit/auto-animate/react";

/** Đường cong chung: nhanh lúc đầu, êm lúc cuối, không nảy. */
export const EASE = [0.2, 0, 0, 1] as const;

/**
 * Bọc toàn app (layout.tsx): người dùng bật "Giảm chuyển động" trên máy thì mọi hiệu ứng của Motion tắt,
 * nội dung đổi ngay. AutoAnimate tự tôn trọng cài đặt này.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

/**
 * Card tự co giãn mượt (180 ms) khi nội dung bên trong đổi: chọn món khác, dòng cảnh báo hiện hoặc ẩn,
 * đổi trạng thái hủy. Không chạy lúc trang vừa tải. Bo góc đặt qua style để Motion sửa méo khi co giãn;
 * viền dày nên dùng box-shadow inset thay cho border.
 */
export function AnimatedCard({
  className,
  innerClassName,
  children,
  radius = 16,
  as = "div",
  ...rest
}: {
  /** Lớp của khung card: nền, viền, padding. */
  className?: string;
  /** Lớp bố cục của nội dung bên trong (flex, gap). */
  innerClassName?: string;
  children: ReactNode;
  radius?: number;
  as?: "div" | "section" | "aside" | "li";
  "aria-label"?: string;
  id?: string;
}) {
  const M = motion[as];
  return (
    <M layout initial={false} transition={{ duration: 0.18, ease: EASE }} style={{ borderRadius: radius }} className={className} {...rest}>
      {/* layout="position": chữ bên trong chỉ dời chỗ, không bị kéo giãn khi card đổi cỡ. */}
      <motion.div layout="position" transition={{ duration: 0.18, ease: EASE }} className={innerClassName}>
        {children}
      </motion.div>
    </M>
  );
}

/** Nhóm các AnimatedCard nằm cạnh nhau để card này đổi cỡ thì card kia dời chỗ mượt theo. */
export function AnimatedGroup({ children }: { children: ReactNode }) {
  return <LayoutGroup>{children}</LayoutGroup>;
}

/**
 * Danh sách có hiệu ứng khi thêm, bớt, đổi chỗ phần tử (phòng đã lưu rời danh sách, dòng mới ở bảng điều phối).
 * Mỗi phần tử con cần key ổn định (mã phiếu, mã phòng), không dùng chỉ số mảng.
 */
export function AnimatedList({
  children,
  className,
  as = "ul",
  ...rest
}: {
  children: ReactNode;
  className?: string;
  as?: "ul" | "div" | "ol";
  "aria-label"?: string;
  role?: string;
}) {
  const [ref] = useAutoAnimate<HTMLElement>({ duration: 180, easing: "cubic-bezier(0.2,0,0,1)" });
  const Tag = as;
  return (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    <Tag ref={ref as any} className={className} {...rest}>
      {children}
    </Tag>
  );
}
