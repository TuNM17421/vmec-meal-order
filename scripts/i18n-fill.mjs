// Điền msgstr còn trống trong messages/<locale>.po từ một file JSON { "câu tiếng Việt": "bản dịch" }.
// Dùng: node scripts/i18n-fill.mjs scripts/i18n-en-phase1.json [en]
import fs from "node:fs";
const [file, locale = "en"] = process.argv.slice(2);
const map = JSON.parse(fs.readFileSync(file, "utf8"));
const path = `messages/${locale}.po`;
const esc = (s) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
const unesc = (s) => s.replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c));
let filled = 0, missing = [];
const out = fs.readFileSync(path, "utf8").replace(/^msgid "((?:[^"\\]|\\.)+)"\nmsgstr ""$/gm, (all, id) => {
  const en = map[unesc(id)];
  if (en === undefined) { missing.push(unesc(id)); return all; }
  filled++;
  return `msgid "${id}"\nmsgstr "${esc(en)}"`;
});
fs.writeFileSync(path, out);
console.log(`đã điền ${filled}, còn thiếu ${missing.length}`);
for (const m of missing) console.log("  " + JSON.stringify(m));
