import { defineConfig } from "vitest/config";
import path from "node:path";

try {
  process.loadEnvFile(".env");
} catch {
  // Không có .env: dùng biến môi trường sẵn có.
}

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error("Thiếu TEST_DATABASE_URL (xem .env.example). Bài kiểm thử sẽ XÓA dữ liệu trong cơ sở dữ liệu này.");
}
if (testDatabaseUrl === process.env.DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL phải khác DATABASE_URL để không xóa nhầm dữ liệu.");
}

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Các bài kiểm thử dùng chung một cơ sở dữ liệu thử nên chạy tuần tự.
    fileParallelism: false,
    // Khóa mã hóa cố định chỉ dùng cho bài kiểm thử (32 byte số 0), không bao giờ dùng ở máy thật.
    env: { DATABASE_URL: testDatabaseUrl, DATA_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64") },
  },
});
