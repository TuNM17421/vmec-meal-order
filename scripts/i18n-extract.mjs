// Gom câu chữ t("…") trong src vào messages/vi.po và thêm dòng chưa dịch vào messages/en.po.
// Chạy: npm run i18n   (next build cũng tự gom nhưng chạy song song, nên chạy lệnh này trước khi commit).
// npm run i18n:check báo các câu tiếng Anh còn thiếu và thoát lỗi nếu còn.
import { readFileSync } from "node:fs";
import { unstable_extractMessages as extractMessages } from "next-intl/extractor";

await extractMessages({
  srcPath: "./src",
  extract: true,
  messages: { path: "./messages", format: "po", locales: "infer", sourceLocale: "vi" },
});

const po = readFileSync("messages/en.po", "utf8");
const missing = [...po.matchAll(/\nmsgid ("(?:[^"\\]|\\.)*"(?:\n"(?:[^"\\]|\\.)*")*)\nmsgstr ""\n(?!")/g)].map((m) => m[1]);
console.log(`messages/en.po: ${missing.length} câu chưa dịch`);
if (process.argv.includes("--check") && missing.length) {
  for (const m of missing.slice(0, 30)) console.log("  ", m);
  process.exit(1);
}
