import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Ngôn ngữ không nằm trên đường dẫn (mã QR đã in vẫn dùng được): /x chạy ngầm trang /vi/x hoặc /en/x
// theo cookie ngon_ngu, chưa chọn thì theo trình duyệt (cùng quy tắc với pickLocale ở src/i18n/locales.ts).
// Làm ở đây thay vì NextResponse.rewrite trong proxy.ts: chạy "next start -H 127.0.0.1" thì proxy thấy host
// "localhost", Next coi rewrite là ra ngoài, gửi lại qua proxy và thành vòng chuyển hướng.
const PAGE = "/:path((?!_next/|vi(?:/|$)|en(?:/|$)|favicon\\.ico$).+)";
// Accept-Language có mục en-* đứng trước mọi mục vi-*.
const EN_FIRST = "(?:\\s*(?![vV][iI])(?![eE][nN])[^,]*,)*\\s*[eE][nN][^,]*(?:,.*)?";
const localeRewrites = (source: string, dest: string) => [
  { source, has: [{ type: "cookie" as const, key: "ngon_ngu", value: "en" }], destination: `/en${dest}` },
  { source, has: [{ type: "cookie" as const, key: "ngon_ngu", value: "vi" }], destination: `/vi${dest}` },
  { source, has: [{ type: "header" as const, key: "accept-language", value: EN_FIRST }], missing: [{ type: "cookie" as const, key: "ngon_ngu", value: "vi" }], destination: `/en${dest}` },
  { source, destination: `/vi${dest}` },
];

const nextConfig: NextConfig = {
  async rewrites() {
    return { beforeFiles: [...localeRewrites("/", ""), ...localeRewrites(PAGE, "/:path")], afterFiles: [], fallback: [] };
  },
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Đăng thực đơn gửi kèm ảnh món (tối đa 8 MB mỗi ảnh); mặc định server action chỉ nhận 1 MB.
    serverActions: { bodySizeLimit: "40mb" },
    proxyClientMaxBodySize: "40mb",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Câu chữ viết thẳng bằng tiếng Việt trong mã (t("Lưu")); khi build, next-intl gom vào messages/vi.po
// và thêm dòng trống vào messages/en.po để dịch (xem docs/i18n.md).
const withNextIntl = createNextIntlPlugin({
  requestConfig: "./src/i18n/request.ts",
  experimental: {
    srcPath: "./src",
    extract: true,
    messages: { path: "./messages", format: "po", locales: "infer", sourceLocale: "vi" },
  },
});

export default withNextIntl(nextConfig);
