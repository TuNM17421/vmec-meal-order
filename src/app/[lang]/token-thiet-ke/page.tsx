import type { Metadata } from "next";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { DietBadge, RestrictionPill } from "@/app/[lang]/_components/diet";
import { Icon, ICON_NAMES } from "@/app/[lang]/_components/icons";
import { Stepper } from "./stepper-demo";

// Trang tra cứu token thiết kế cho người làm giao diện. Không có nút hay mục menu nào trỏ tới:
// chỉ mở bằng đường dẫn /token-thiet-ke (vẫn cần đăng nhập như mọi trang nhân viên, proxy.ts).
// Token đọc thẳng từ globals.css lúc dựng trang nên luôn khớp với hệ thống, không phải chép tay.

export const metadata: Metadata = { title: "Token thiết kế", robots: { index: false, follow: false } };

const ROOT = process.cwd();
const CSS_FILE = path.join(ROOT, "src/app/[lang]/globals.css");

type Token = { name: string; value: string; note?: string };

/** Đọc các biến trong khối @theme, kèm chú thích /* … *\/ ngay phía trên (nếu có). */
function readTheme(css: string): Token[] {
  const body = css.match(/@theme\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const out: Token[] = [];
  let note: string | undefined;
  for (const part of body.split(/(\/\*[\s\S]*?\*\/)/)) {
    if (part.startsWith("/*")) {
      note = part.replace(/^\/\*|\*\/$/g, "").replace(/\s*\n\s*\*?\s*/g, " ").trim();
      continue;
    }
    for (const m of part.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      out.push({ name: m[1], value: m[2].trim(), note });
      note = undefined;
    }
  }
  return out;
}

/** Lớp dùng chung trong @layer components (chỉ tên lớp gốc, bỏ biến thể :hover, :has…). */
function readComponents(css: string): string[] {
  const layer = css.slice(css.indexOf("@layer components"));
  const names = new Set<string>();
  for (const m of layer.matchAll(/^\s{2}(?:[a-z]+)?\.([a-z][\w-]*)[^{\n]*\{/gm)) names.add(m[1]);
  return [...names];
}

/** Đếm cỡ chữ đang dùng trong mã giao diện, để thấy chỗ còn lẻ (chưa gom thành thang chữ). */
function countTextSizes(scale: Record<string, string>): [string, number][] {
  const counts = new Map<string, number>();
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = path.join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".tsx")) {
        const src = readFileSync(p, "utf8");
        for (const m of src.matchAll(/\btext-(\[\d+(?:\.\d+)?px\]|xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl|7xl|8xl|9xl)(?![\w-])/g)) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
      }
    }
  };
  walk(path.join(ROOT, "src/app"));
  const px = (k: string) => parseFloat(scale[k] ?? k.slice(1, -1)) || 0;
  return [...counts].sort((a, b) => px(a[0]) - px(b[0]) || a[0].localeCompare(b[0]));
}

export default function TokenPage() {
  const css = readFileSync(CSS_FILE, "utf8");
  const tokens = readTheme(css);
  const colors = tokens.filter((t) => t.name.startsWith("--color-") && !t.name.startsWith("--color-d-"));
  const diets = tokens.filter((t) => t.name.startsWith("--color-d-"));
  const radii = tokens.filter((t) => t.name.startsWith("--radius-"));
  const shadows = tokens.filter((t) => t.name.startsWith("--shadow-"));
  const fonts = tokens.filter((t) => t.name.startsWith("--font-"));
  const components = readComponents(css);
  const scaleTokens = tokens.filter((t) => /^--text-[\w]+$/.test(t.name));
  const TW_PX = Object.fromEntries(scaleTokens.map((t) => [t.name.slice(7), t.value]));
  const sizes = countTextSizes(TW_PX);
  const counts = new Map(sizes);

  return (
    <main className="mx-auto flex max-w-[1100px] flex-col gap-10 px-6 py-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold">Token thiết kế</h1>
        <p className="meta max-w-[720px]">
          Đọc trực tiếp từ <code className="font-mono">src/app/[lang]/globals.css</code> mỗi lần dựng trang. Dùng trong Tailwind bằng tên bỏ tiền tố, ví dụ{" "}
          <code className="font-mono">--color-primary</code> → <code className="font-mono">bg-primary</code>, <code className="font-mono">--radius-ctl</code> →{" "}
          <code className="font-mono">rounded-ctl</code>, <code className="font-mono">--shadow-pop</code> → <code className="font-mono">shadow-pop</code>.
        </p>
      </header>

      <Section title="Màu hệ thống" count={colors.length}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {colors.map((t) => (
            <Swatch key={t.name} token={t} />
          ))}
        </div>
      </Section>

      <Section title="Màu chế độ ăn" count={diets.length} hint="Màu chỉ dành cho chế độ ăn; đỏ chỉ cho dị ứng, kiêng khem, ra viện.">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {diets.map((t) => (
            <Swatch key={t.name} token={t} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DietBadge code="BT" name="Bình thường" />
          <DietBadge code="GM" name="Giảm muối" />
          <DietBadge code="DTD" name="Đái tháo đường" />
          <DietBadge code="LONG" name="Lỏng" />
          <DietBadge code="MEM" name="Mềm" />
          <DietBadge code="BT" name="Bình thường (lớn)" large />
          <RestrictionPill label="Kiêng hải sản" />
        </div>
      </Section>

      <Section title="Bo góc" count={radii.length} hint="Ngoài ra: rounded-xl 12px cho nút, ô nhập; rounded-2xl 16px cho thẻ; rounded-full cho nhãn.">
        <div className="flex flex-wrap gap-4">
          {[...radii, { name: "rounded-xl", value: "12px" }, { name: "rounded-2xl", value: "16px" }].map((t) => (
            <div key={t.name} className="flex flex-col items-center gap-2">
              <div className="size-24 border-2 border-primary bg-primary-soft" style={{ borderRadius: t.value }} />
              <Code>{t.name}</Code>
              <span className="meta">{t.value}</span>
            </div>
          ))}
        </div>
        <Notes tokens={radii} />
      </Section>

      <Section title="Bóng đổ" count={shadows.length}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-6 rounded-2xl bg-ground p-6">
          {shadows.map((t) => (
            <div key={t.name} className="flex h-28 flex-col justify-end gap-1 rounded-xl bg-surface p-3" style={{ boxShadow: t.value }}>
              <Code>{t.name}</Code>
              <span className="meta break-all text-xs">{t.value}</span>
            </div>
          ))}
        </div>
        <Notes tokens={shadows} />
      </Section>

      <Section title="Phông chữ" count={fonts.length}>
        {fonts.map((t) => (
          <div key={t.name} className="flex flex-col gap-1">
            <Code>{t.name}</Code>
            <span className="text-xl" style={{ fontFamily: t.value }}>
              Suất ăn nội trú, Bệnh nhân A · 0123456789
            </span>
            <span className="meta break-all text-xs">{t.value}</span>
          </div>
        ))}
      </Section>

      <Section title="Thang chữ" count={scaleTokens.length} hint="Chỉ dùng các cỡ trong thang (text-2xs … text-5xl); không viết text-[Npx]. Cột phải: số chỗ đang dùng trong mã giao diện (src/app).">
        <div className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface">
          {[...Object.keys(TW_PX).map((k) => [k, counts.get(k) ?? 0] as const), ...sizes.filter(([k]) => !(k in TW_PX))].map(([k, n]) => (
            <div key={k} className={`flex items-baseline gap-4 px-4 py-2 ${k in TW_PX ? "" : "bg-danger-soft"}`}>
              <Code className="w-28 flex-none">text-{k}</Code>
              <span className="meta num w-16 flex-none">{TW_PX[k] ?? `${k.slice(1, -1)} (lẻ)`}</span>
              <span className="min-w-0 flex-1 truncate" style={{ fontSize: TW_PX[k] ?? k.slice(1, -1) }}>
                Đặt suất ăn cho phòng 301
              </span>
              <span className="meta num flex-none">{n} chỗ</span>
            </div>
          ))}
        </div>
        <Notes tokens={scaleTokens} />
      </Section>

      <Section title="Lớp dùng chung" count={components.length} hint="Khai báo trong @layer components của globals.css. Dùng lớp này thay vì tự viết lại kiểu.">
        <div className="flex flex-wrap gap-1.5">
          {components.map((c) => (
            <Code key={c}>.{c}</Code>
          ))}
        </div>
        <Demo label=".btn .btn-pri / .btn-ghost / .btn-danger / .btn-sm">
          <button type="button" className="btn btn-pri">
            <Icon name="check" size={20} /> Lưu
          </button>
          <button type="button" className="btn btn-ghost">Huỷ</button>
          <button type="button" className="btn btn-danger">Xoá</button>
          <button type="button" className="btn btn-pri" disabled>
            Đang tắt
          </button>
          <button type="button" className="btn btn-ghost btn-sm">Nút nhỏ</button>
        </Demo>
        <Demo label=".inp / .inp-sm / aria-invalid">
          <input className="inp max-w-[260px]" placeholder="Ô nhập" readOnly />
          <input className="inp inp-sm max-w-[200px]" placeholder="Ô nhập nhỏ" readOnly />
          <input className="inp max-w-[220px]" aria-invalid="true" defaultValue="Sai định dạng" readOnly />
        </Demo>
        <Demo label=".chip / .chip-danger / .opt + .radio">
          <label className="chip">
            <input type="checkbox" className="sr-only" /> Chưa chọn
          </label>
          <label className="chip">
            <input type="checkbox" className="sr-only" defaultChecked /> Đã chọn
          </label>
          <label className="chip chip-danger">
            <input type="checkbox" className="sr-only" defaultChecked /> Dị ứng
          </label>
          <label className="opt min-w-[220px]">
            <input type="radio" name="opt-demo" className="sr-only" defaultChecked />
            <span className="radio" /> Lựa chọn đang chọn
          </label>
          <label className="opt min-w-[220px]">
            <input type="radio" name="opt-demo" className="sr-only" />
            <span className="radio" /> Lựa chọn khác
          </label>
        </Demo>
        <Demo label=".pill / .pill-warn / .pill-lock / .pill-todo / .pill-off">
          <span className="pill pill-todo">Cần hỏi</span>
          <span className="pill pill-warn">Sắp chốt</span>
          <span className="pill pill-lock">Đã chốt</span>
          <span className="pill pill-off">Ra viện</span>
        </Demo>
        <Demo label=".seg (khung nút chuyển)">
          <div className="seg inline-flex">
            <span className="flex min-h-11 items-center rounded-ctl-in bg-surface px-4 font-semibold shadow-thumb">Hôm nay</span>
            <span className="flex min-h-11 items-center rounded-ctl-in px-4 font-semibold text-muted">Ngày mai</span>
          </div>
        </Demo>
        <Demo label="Stepper (component)">
          <Stepper />
        </Demo>
        <Demo label=".card / .note / .alert-danger / .meta / .num">
          <div className="card flex min-w-[240px] flex-col gap-1 p-4">
            <b>Thẻ .card</b>
            <span className="meta">Dòng phụ .meta</span>
            <span className="num text-xl font-bold">1.234</span>
          </div>
          <div className="note min-w-[240px]">Ghi chú .note</div>
          <div className="alert-danger min-w-[280px]">
            <Icon name="warn" size={20} /> Cảnh báo .alert-danger
          </div>
        </Demo>
        <Demo label=".toast">
          <div className="toast">
            <Icon name="check" size={20} className="text-toast-ok" /> Đã lưu
            <span className="ml-auto font-semibold text-toast-link">Hoàn tác</span>
          </div>
        </Demo>
        <Demo label=".dlg / .sheet (hộp thoại, tấm dưới; xem tĩnh, không mở thật)">
          <div className="flex w-full flex-wrap items-end gap-6 rounded-2xl bg-scrim p-6">
            <div className="w-[300px] rounded-dlg bg-surface p-6 shadow-pop">
              <b>Hộp thoại .dlg</b>
              <p className="meta mt-1">rounded-dlg, shadow-pop, nền phủ bg-scrim</p>
            </div>
            <div className="w-[300px] rounded-t-sheet bg-surface p-5 shadow-pop">
              <b>Tấm dưới .sheet</b>
              <p className="meta mt-1">rounded-t-sheet</p>
            </div>
          </div>
        </Demo>
      </Section>

      <Section title="Biểu tượng" count={ICON_NAMES.length} hint="<Icon name=… /> trong _components/icons.tsx.">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2">
          {ICON_NAMES.map((n) => (
            <div key={n} className="flex flex-col items-center gap-2 rounded-xl border border-line bg-surface p-3">
              <Icon name={n} />
              <span className="meta text-xs">{n}</span>
            </div>
          ))}
        </div>
      </Section>
    </main>
  );
}

function Section({ title, count, hint, children }: { title: string; count: number; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 border-b border-line pb-2">
        <h2 className="text-xl font-bold">
          {title} <span className="meta num font-normal">({count})</span>
        </h2>
        {hint && <p className="meta">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Swatch({ token }: { token: Token }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface">
      <div className="h-16 border-b border-line" style={{ background: token.value }} />
      <div className="flex flex-col gap-0.5 p-2.5">
        <Code>{token.name.replace("--color-", "")}</Code>
        <span className="meta font-mono text-xs">{token.value}</span>
        {token.note && <span className="meta text-xs">{token.note}</span>}
      </div>
    </div>
  );
}

function Notes({ tokens }: { tokens: Token[] }) {
  const notes = [...new Set(tokens.map((t) => t.note).filter(Boolean))];
  return notes.length ? (
    <ul className="meta list-disc pl-5">
      {notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  ) : null;
}

function Demo({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <Code className="self-start">{label}</Code>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-tint p-4">{children}</div>
    </div>
  );
}

function Code({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <code className={`rounded-md bg-soft px-1.5 py-0.5 font-mono text-sm text-ink ${className}`}>{children}</code>;
}
