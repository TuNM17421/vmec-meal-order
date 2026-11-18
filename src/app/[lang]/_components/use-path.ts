"use client";

import { usePathname } from "next/navigation";

/**
 * Đường dẫn đang mở, bỏ tiền tố ngôn ngữ. proxy.ts viết lại /x thành /vi/x hoặc /en/x nên lúc dựng trên máy chủ
 * usePathname() thấy /vi/x còn trên trình duyệt thấy /x; dùng hàm này để hai bên khớp nhau (tránh lỗi hydrate).
 */
export function usePath(): string {
  return usePathname().replace(/^\/(vi|en)(?=\/|$)/, "") || "/";
}
