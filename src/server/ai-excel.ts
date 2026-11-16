// AI đọc file thực đơn Excel sai mẫu (plan AI, mục 1a).
// Quy tắc:
//  - Chỉ dùng khi bộ đọc ba bố cục không đọc được, hoặc file có dòng lỗi; bếp bấm "Nhờ AI đọc file này".
//  - Gửi chữ trong các ô (không gửi file gốc). File thực đơn chỉ có ngày, bữa, tên món, không có thông tin người bệnh.
//  - Kết quả là các dòng MenuRow, đi tiếp qua planMenuImport như file thường, nên mọi kiểm tra và màn kiểm tra giữ nguyên.
//  - Khi đăng, dùng lại đúng các dòng đã xem ở màn kiểm tra (không gọi AI lần nữa), để thứ đăng khớp thứ bếp đã xem.
import type { MenuTrack, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { askJson, type AiClient } from "./ai";
import { type MenuRow, validIso, workbookText } from "./menu";

type Db = PrismaClient;

const SYSTEM = `Bạn đọc file thực đơn bệnh viện (đã chuyển thành chữ, mỗi dòng bắt đầu bằng số dòng Excel, các ô cách nhau bằng TAB).
Trả về danh sách món theo từng ngày và bữa:
- date: yyyy-mm-dd. Ngày ghi kiểu Việt Nam là ngày/tháng/năm. Năm thiếu thì lấy theo ngày khác trong file.
- meal: SANG, TRUA hoặc TOI. Bữa phụ, bữa xế hay bữa đêm thì bỏ qua.
- track: O_CU nếu trang tính hoặc tiêu đề có chữ "ở cữ", còn lại CHUNG.
- dish: tên món đúng như trong ô, mỗi món một mục. Ô có nhiều món cách nhau bằng dấu chấm phẩy, xuống dòng hoặc dấu "+" thì tách ra.
  Không lấy dòng tiêu đề, ghi chú, giá tiền, "chọn 1 trong 2".
- row: số dòng Excel có món đó.
Không đoán món không có trong file.`;

export const menuRowsSchema = z
  .array(
    z.object({
      row: z.number().int().min(0).max(100_000),
      serviceDate: z.string().refine(validIso, "Ngày không hợp lệ"),
      meal: z.enum(["SANG", "TRUA", "TOI"]),
      track: z.enum(["CHUNG", "O_CU"]),
      dishName: z.string().trim().min(1).max(120),
    }),
  )
  .max(2000);

/** Nhờ AI đọc file. Trả null khi không đọc được file hoặc AI không trả lời. */
export async function aiReadMenu(db: Db | null, data: ArrayBuffer, opts: { client?: AiClient } = {}): Promise<MenuRow[] | null> {
  const sheets = await workbookText(data);
  if (!sheets?.length) return null;
  const out = await askJson(db, {
    task: "doc-excel",
    system: SYSTEM,
    prompt: sheets.map((s) => `=== Trang tính "${s.sheet}" ===\n${s.text}`).join("\n\n"),
    schema: z.object({
      items: z.array(z.object({ row: z.number().int(), date: z.string(), meal: z.enum(["SANG", "TRUA", "TOI"]), track: z.enum(["CHUNG", "O_CU"]), dish: z.string() })),
    }),
    maxTokens: 16000,
    client: opts.client,
  });
  if (!out) return null;
  const rows = out.items
    .map((i) => ({ row: i.row, serviceDate: i.date.trim(), meal: i.meal, track: i.track as MenuTrack, dishName: i.dish.replace(/\s+/g, " ").trim() }))
    .filter((r) => r.dishName && validIso(r.serviceDate));
  return rows.length ? rows : null;
}
