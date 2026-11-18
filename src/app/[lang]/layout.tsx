import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "./globals.css";
import { NextIntlClientProvider } from "next-intl";
import { getExtracted } from "next-intl/server";
import { lang } from "next/root-params";
import { LOCALES } from "@/i18n/locales";
import { MotionProvider } from "./_components/motion";

// Font theo canvas UI/UX; next/font tải về lúc build và phục vụ từ chính máy chủ (trình duyệt không gọi Google).
const font = Be_Vietnam_Pro({
  subsets: ["vietnamese", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-be-vietnam",
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getExtracted();
  return {
    title: t("Đặt suất ăn"),
    description: t("Hệ thống đặt suất ăn bệnh nhân nội trú, phòng Bếp"),
  };
}

/** Dựng sẵn cả hai ngôn ngữ; proxy.ts chọn bản theo cookie hoặc trình duyệt. */
export function generateStaticParams() {
  return LOCALES.map((l) => ({ lang: l }));
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: LayoutProps<"/[lang]">) {
  return (
    <html lang={await lang()} className={`h-full antialiased ${font.variable}`}>
      <body className="flex min-h-full flex-col font-sans">
        <NextIntlClientProvider>
          <MotionProvider>{children}</MotionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
