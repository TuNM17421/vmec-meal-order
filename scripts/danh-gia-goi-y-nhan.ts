// Đo gợi ý nhãn kiêng khem trên file CSV giả lập (kế hoạch tuần 3): tỉ lệ đúng, số dòng phải sửa, số ca AI gắn cờ.
// Chạy: npx tsx scripts/danh-gia-goi-y-nhan.ts <file.csv> [bao-cao.md]
// Cần ANTHROPIC_API_KEY. Chỉ gửi cột ghi_chu_tu_do (mỗi ghi chú khác nhau gửi một lần), không gửi cột nào khác.
import { readFileSync, writeFileSync } from "node:fs";
import { aiModel } from "../src/server/ai";
import { suggestTags, type TagOption, type TagSuggestion } from "../src/server/ai-tags";

// Giống danh mục trong prisma/seed.ts.
const TAGS: TagOption[] = [
  { code: "KIENG_BO", label: "Kiêng bò" },
  { code: "KIENG_HAI_SAN", label: "Kiêng hải sản" },
  { code: "AN_NHAT", label: "Ăn nhạt" },
  { code: "KHONG_MO", label: "Không mỡ" },
  { code: "KHONG_CAY", label: "Không cay" },
  { code: "CHAY", label: "Ăn chay" },
  { code: "HALAL", label: "Halal" },
];

/** CSV có ngoặc kép, không có xuống dòng trong ô. */
function parseCsv(text: string): Record<string, string>[] {
  const split = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q && c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = !q;
      else if (c === "," && !q) {
        out.push(cur);
        cur = "";
      } else cur += c;
    }
    out.push(cur);
    return out;
  };
  const [head, ...rows] = text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean);
  const cols = split(head);
  return rows.map((r) => Object.fromEntries(split(r).map((v, i) => [cols[i], v.trim()])));
}

const label = (codes: string[]) => codes.map((c) => TAGS.find((t) => t.code === c)?.label ?? c).join("; ") || "(không nhãn)";
const toCodes = (s: string) =>
  s
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const t = TAGS.find((t) => t.label.toLowerCase() === x.toLowerCase());
      if (!t) throw new Error(`Nhãn "${x}" không có trong danh mục`);
      return t.code;
    });
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

async function main() {
  const [file, outFile] = process.argv.slice(2);
  if (!file) throw new Error("Thiếu đường dẫn file CSV");
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("Chưa có ANTHROPIC_API_KEY");
  const rows = parseCsv(readFileSync(file, "utf8"));
  const notes = [...new Set(rows.map((r) => r.ghi_chu_tu_do).filter(Boolean))];

  const got = new Map<string, TagSuggestion | null>();
  for (let i = 0; i < notes.length; i += 4) {
    await Promise.all(notes.slice(i, i + 4).map(async (n) => got.set(n, await suggestTags(null, n, TAGS))));
    process.stdout.write(`${Math.min(i + 4, notes.length)}/${notes.length} ghi chú\r`);
  }

  let right = 0;
  let flagged = 0;
  let wrongUnflagged = 0;
  let empty = 0;
  const perNote = new Map<string, { n: number; truth: string[]; ok: boolean }>();
  for (const r of rows) {
    const truth = toCodes(r.kieng_khem);
    const note = r.ghi_chu_tu_do;
    // Không có ghi chú thì AI không đoán: nhãn để người dùng tự chọn, tính như một dòng phải sửa nếu đáp án có nhãn.
    const s = note ? got.get(note) : null;
    if (!note) empty++;
    const codes = s?.codes ?? [];
    const ok = same(codes, truth);
    if (ok) right++;
    if (s?.unsure) flagged++;
    if (!ok && !s?.unsure) wrongUnflagged++;
    if (note) {
      const k = `${note}\u0000${truth.join(";")}`;
      const p = perNote.get(k) ?? { n: 0, truth, ok };
      p.n++;
      perNote.set(k, p);
    }
  }

  const pct = (x: number) => `${Math.round((x / rows.length) * 1000) / 10}%`;
  const lines = [
    `# Đo gợi ý nhãn kiêng khem bằng AI`,
    ``,
    `File: ${file.split("/").pop()} (${rows.length} dòng, ${notes.length} ghi chú khác nhau). Mô hình: ${aiModel("nhan-kieng")}. Chỉ gửi nội dung ghi chú.`,
    ``,
    `- Đúng hoàn toàn: **${right}/${rows.length}** (${pct(right)})`,
    `- Phải sửa: **${rows.length - right}** dòng, trong đó ${wrongUnflagged} dòng sai mà AI không gắn cờ`,
    `- AI gắn cờ "không chắc": ${flagged} dòng`,
    `- Dòng không có ghi chú (AI không đoán): ${empty}`,
    ``,
    `| Ghi chú | Số dòng | Đáp án | AI gợi ý | Cờ | Kết quả | Lý do AI |`,
    `|---|---|---|---|---|---|---|`,
    ...[...perNote.entries()]
      .sort((a, b) => Number(a[1].ok) - Number(b[1].ok) || b[1].n - a[1].n)
      .map(([k, p]) => {
        const note = k.split("\u0000")[0];
        const s = got.get(note);
        return `| ${note} | ${p.n} | ${label(p.truth)} | ${s ? label(s.codes) : "(lỗi)"} | ${s?.unsure ? "có" : ""} | ${p.ok ? "đúng" : "**sai**"} | ${s?.reason.replace(/\|/g, "/") ?? ""} |`;
      }),
  ];
  const md = lines.join("\n") + "\n";
  if (outFile) writeFileSync(outFile, md);
  console.log(`\n${md}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
