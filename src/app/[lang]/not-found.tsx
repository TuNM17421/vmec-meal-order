import type { Metadata } from "next";
import { getExtracted } from "next-intl/server";
import { StatusPage } from "./_components/status-page";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return { title: t("Không tìm thấy trang · Suất ăn nội trú") };
}

export default async function NotFound() {
  const t = await getExtracted();
  return (
    <StatusPage icon="search" title={t("Không tìm thấy trang")}>
      {t("Đường dẫn có thể đã cũ hoặc gõ nhầm. Mở lại từ Trang chủ hoặc thanh bên trái.")}
    </StatusPage>
  );
}
