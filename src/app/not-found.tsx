import type { Metadata } from "next";
import { StatusPage } from "./_components/status-page";

export const metadata: Metadata = { title: "Không tìm thấy trang · Suất ăn nội trú" };

export default function NotFound() {
  return (
    <StatusPage icon="search" title="Không tìm thấy trang">
      Đường dẫn có thể đã cũ hoặc gõ nhầm. Mở lại từ Trang chủ hoặc thanh bên trái.
    </StatusPage>
  );
}
