// Tên khoa và hạng phòng hiển thị gọn.

/** Tên ngắn cho chip chọn khoa: "Nội trú ngoại" → "Ngoại", "Cấp cứu lưu" giữ nguyên. */
export function deptShort(name: string): string {
  const s = name.replace(/^Khoa /, "").replace(/^Nội trú /i, "");
  return s.charAt(0).toLocaleUpperCase("vi") + s.slice(1);
}

/** Tên khoa kèm tầng cho thanh trên: "Nội trú nội · Tầng 3". Khu không theo tầng (biệt thự) thì bỏ tầng. */
export function deptTitle(d: { name: string; floor: number }, locale?: string): string {
  const name = d.name;
  return d.floor > 0 ? `${name} · ${floorLabel(d.floor, locale)}` : name;
}

/** "Tầng 3" / "Floor 3". */
export function floorLabel(floor: number, locale?: string): string {
  return locale === "en" ? `Floor ${floor}` : `Tầng ${floor}`;
}

/** Dòng phụ "Tầng 3 · 15 phòng" và chữ cạnh tên "Tầng 3"; khu không theo tầng (tầng 0) thì bỏ tầng. */
export function deptLines(d: { floor: number; rooms?: number }, roomWord?: string, locale?: string) {
  const floor = d.floor > 0 ? floorLabel(d.floor, locale) : "";
  const word = roomWord ?? (locale === "en" ? (d.rooms === 1 ? "room" : "rooms") : "phòng");
  return { aside: floor || undefined, sub: [floor, d.rooms !== undefined ? `${d.rooms} ${word}` : ""].filter(Boolean).join(" · ") || undefined };
}

export const TIER_LABEL = { THUONG: "Thường", VVIP: "VVIP", TONG_THONG: "Tổng thống" } as const;
