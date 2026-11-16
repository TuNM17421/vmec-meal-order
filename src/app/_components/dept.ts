// Tên khoa và hạng phòng hiển thị gọn.

/** Tên ngắn cho chip chọn khoa: "Nội trú ngoại" → "Ngoại", "Cấp cứu lưu" giữ nguyên. */
export function deptShort(name: string): string {
  const s = name.replace(/^Khoa /, "").replace(/^Nội trú /i, "");
  return s.charAt(0).toLocaleUpperCase("vi") + s.slice(1);
}

/** Tên khoa kèm tầng cho thanh trên: "Nội trú nội · Tầng 3". Khu không theo tầng (biệt thự) thì bỏ tầng. */
export function deptTitle(d: { name: string; floor: number }): string {
  const name = d.name;
  return d.floor > 0 ? `${name} · Tầng ${d.floor}` : name;
}

/** Dòng phụ "Tầng 3 · 15 phòng" và chữ cạnh tên "Tầng 3"; khu không theo tầng (tầng 0) thì bỏ tầng. */
export function deptLines(d: { floor: number; rooms?: number }, roomWord = "phòng") {
  const floor = d.floor > 0 ? `Tầng ${d.floor}` : "";
  return { aside: floor || undefined, sub: [floor, d.rooms !== undefined ? `${d.rooms} ${roomWord}` : ""].filter(Boolean).join(" · ") || undefined };
}

export const TIER_LABEL = { THUONG: "Thường", VVIP: "VVIP", TONG_THONG: "Tổng thống" } as const;
