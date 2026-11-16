// Nhãn màu theo chế độ ăn. Mã lạ dùng màu trung tính.
const STYLE: Record<string, { text: string; bg: string; bar: string }> = {
  BT: { text: "text-d-bt", bg: "bg-d-bt-soft", bar: "bg-d-bt-bar" },
  GM: { text: "text-d-gm", bg: "bg-d-gm-soft", bar: "bg-d-gm" },
  DTD: { text: "text-d-dtd", bg: "bg-d-dtd-soft", bar: "bg-d-dtd" },
  LONG: { text: "text-d-long", bg: "bg-d-long-soft", bar: "bg-d-long" },
  MEM: { text: "text-d-mem", bg: "bg-d-mem-soft", bar: "bg-d-mem" },
};
const NEUTRAL = { text: "text-muted", bg: "bg-soft", bar: "bg-line" };

export function dietStyle(code: string) {
  return STYLE[code] ?? NEUTRAL;
}

/** Bỏ hậu tố "(mock)" khi hiển thị cho gọn. */
export function dietShortName(name: string) {
  return name.replace(/\s*\(mock\)$/, "");
}

/** shrink: co lại và cắt chữ khi chỗ hẹp, thay vì đè sang phần bên cạnh. */
export function DietBadge({ code, name, large, shrink }: { code: string; name: string; large?: boolean; shrink?: boolean }) {
  const s = dietStyle(code);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold whitespace-nowrap ${shrink ? "min-w-0" : "flex-none"} ${s.bg} ${s.text} ${
        large ? "h-9 px-3.5 text-base" : "h-6 px-2.5 text-[13px]"
      }`}
    >
      <span aria-hidden className={`size-2 flex-none rounded-full ${s.bar}`} />
      <span className={shrink ? "truncate" : undefined}>{dietShortName(name)}</span>
    </span>
  );
}

/** Kiêng khem: đỏ, vì đỏ chỉ dành cho dị ứng và kiêng khem. */
export function RestrictionPill({ label }: { label: string }) {
  return (
    <span className="inline-flex h-6 items-center rounded-full border border-danger/40 bg-danger-soft px-2.5 text-[13px] font-semibold text-danger">
      {label}
    </span>
  );
}
