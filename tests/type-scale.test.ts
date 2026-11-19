import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Thang chữ trong globals.css (--text-xs … --text-5xl). Cỡ lẻ text-[Npx] hoặc ngoài thang làm giao diện lệch nhau,
// nên chặn ngay ở test. Ngoại lệ: bản in (print:) cần chữ rất lớn trên giấy.
const ROOT = path.join(__dirname, "../src/app");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
  });
}

describe("thang chữ", () => {
  it("không dùng cỡ chữ lẻ ngoài thang", () => {
    const bad: string[] = [];
    for (const f of files(ROOT)) {
      readFileSync(f, "utf8").split("\n").forEach((line, i) => {
        for (const m of line.matchAll(/(?<![\w-])((?:[\w-]+:)*)text-(\[\d+(?:\.\d+)?(?:px|rem)\]|[6-9]xl)(?![\w-])/g)) {
          if (!m[1].includes("print:")) bad.push(`${path.relative(ROOT, f)}:${i + 1} ${m[0]}`);
        }
      });
    }
    expect(bad).toEqual([]);
  });

  it("CSS dùng biến thang chữ", () => {
    const css = readFileSync(path.join(ROOT, "[lang]/globals.css"), "utf8");
    expect(css.match(/font-size:\s*\d+px/g) ?? []).toEqual([]);
  });
});
