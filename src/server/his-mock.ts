import type { Gender } from "@prisma/client";

/**
 * HIS giả lập: thay cho hệ thống thông tin bệnh viện thật khi demo. Nhập PID (9 chữ số) thì "HIS" trả về
 * họ tên, giới tính, ngày sinh. TOÀN BỘ là dữ liệu bịa, không phải người thật, và chỉ để hiện trên form;
 * hệ thống không lưu họ tên (chỉ lưu nhãn "Bệnh nhân A" như trước).
 *
 * Quy ước để demo đủ các trường hợp:
 *  - PID có trong DEMO: trả đúng bản ghi đó.
 *  - PID bắt đầu bằng 9: HIS không có người này ("không tìm thấy").
 *  - PID khác: tạo một người giả cố định theo các chữ số của PID (cùng PID luôn ra cùng kết quả).
 *
 * Khi có HIS thật, thay hisLookup bằng lời gọi API; phần còn lại giữ nguyên.
 */
export const HIS_PID_RE = /^\d{9}$/;

export type HisPatient = { pid: string; name: string; gender: Gender; birthDate: string };

const DEMO: Record<string, Omit<HisPatient, "pid">> = {
  "240000001": { name: "Nguyễn Văn Demo", gender: "NAM", birthDate: "1956-03-12" },
  "240000002": { name: "Trần Thị Mẫu", gender: "NU", birthDate: "1972-11-05" },
  "240000003": { name: "Lê Văn Thử", gender: "NAM", birthDate: "1990-07-21" },
  "240000004": { name: "Phạm Thị Giả Lập", gender: "NU", birthDate: "2001-01-30" },
};

const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi"];
const MIDDLE: Record<Gender, string[]> = { NAM: ["Văn", "Minh", "Đức", "Quốc"], NU: ["Thị", "Ngọc", "Thu", "Mai"] };
const GIVEN: Record<Gender, string[]> = { NAM: ["Demo", "Thử", "Mẫu", "Kiểm"], NU: ["Demo", "Thử", "Mẫu", "Kiểm"] };

/** Người giả cố định theo PID (không ngẫu nhiên, để demo lặp lại được). */
function fake(pid: string): HisPatient {
  const d = pid.split("").map(Number);
  const gender: Gender = d[8] % 2 ? "NAM" : "NU";
  const year = 1940 + ((d[3] * 10 + d[4]) % 66);
  const month = 1 + ((d[5] + d[6]) % 12);
  const day = 1 + ((d[7] * 3 + d[8]) % 28);
  const name = `${FAMILY[d[2] % 8]} ${MIDDLE[gender][d[6] % 4]} ${GIVEN[gender][d[7] % 4]}`;
  return { pid, name, gender, birthDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` };
}

/** Tra PID trên "HIS". delayMs giả độ trễ mạng (form dùng để thấy trạng thái đang tra cứu). */
export async function hisLookup(pid: string, opts: { delayMs?: number } = {}): Promise<HisPatient | null> {
  if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
  if (!HIS_PID_RE.test(pid) || pid.startsWith("9")) return null;
  const demo = DEMO[pid];
  return demo ? { pid, ...demo } : fake(pid);
}
