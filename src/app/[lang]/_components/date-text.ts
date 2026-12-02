// Gõ ngày dạng dd/mm/yyyy cho DatePicker. Tách khỏi component để kiểm thử không cần trình duyệt.

export type ParsedDate = { iso: string } | { error: "empty" | "incomplete" | "invalid" | "future" | "tooOld" };

const pad = (n: number, w: number) => String(n).padStart(w, "0");

/** Thứ tự luôn là ngày/tháng/năm, không đoán kiểu Mỹ. Nhận "5/3/1980", "05-03-1980", "05031980" và "1980-03-05". Năm phải đủ 4 số. */
export function parseDateText(text: string, min: string, max: string): ParsedDate {
  const s = text.trim();
  if (!s) return { error: "empty" };
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  const m = iso ? [s, iso[3], iso[2], iso[1]] : (s.match(/^(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{4})$/) ?? s.match(/^(\d{2})(\d{2})(\d{4})$/));
  if (!m) return { error: "incomplete" };
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  // Năm dưới 100 bị Date hiểu thành 19xx; ngày không có thật (31/02) bị dồn sang tháng sau.
  if (y < 100 || date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return { error: "invalid" };
  const out = `${pad(y, 4)}-${pad(mo, 2)}-${pad(d, 2)}`;
  if (out > max) return { error: "future" };
  if (out < min) return { error: "tooOld" };
  return { iso: out };
}

/** Tự thêm dấu "/" khi gõ tiếp ở cuối ô. Xóa lùi hoặc sửa giữa ô thì để nguyên, con trỏ không nhảy. */
export function maskDateText(prev: string, next: string, atEnd: boolean): string {
  const s = next.replace(/[^\d/.\-\s]/g, "").slice(0, 10);
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 2)}/${s.slice(2, 4)}/${s.slice(4)}`;
  if (!atEnd || s.length <= prev.length) return s;
  // Vừa tự thêm "/" mà người dùng gõ "/" nữa.
  if (/\/\/$/.test(s)) return s.slice(0, -1);
  if (/^\d{2}$/.test(s) || /^\d{1,2}\/\d{2}$/.test(s)) return `${s}/`;
  // Gõ tiếp sau khi đã xóa dấu "/": "051" → "05/1".
  const m = s.match(/^(\d{1,2}\/)?(\d{2})(\d)$/);
  return m ? `${m[1] ?? ""}${m[2]}/${m[3]}` : s;
}
