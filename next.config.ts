import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Ngôn ngữ không nằm trên đường dẫn: src/proxy.ts viết lại /x thành /vi/x hoặc /en/x (giữ nguyên query).
const nextConfig: NextConfig = {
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
