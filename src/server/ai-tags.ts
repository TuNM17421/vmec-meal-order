// Gợi ý nhãn kiêng khem từ ghi chú ăn uống tự do (đề xuất AI ở báo cáo tuần 2).
// Quy tắc:
//  - Chỉ gửi đúng nội dung ghi chú và danh mục nhãn. Không gửi nhãn bệnh nhân, PID, phòng, khoa hay chế độ ăn.
//  - AI chỉ gợi ý: người dùng tự bấm chọn nhãn rồi mới lưu. AI gắn cờ "không chắc" khi ghi chú mơ hồ.
//  - Bật tắt chung với mọi tính năng AI: aiEnabled() trong ./ai.ts (khóa API và công tắc ở Cấu hình).
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { askJson, type AiClient } from "./ai";

/** Ghi chú dài hơn thì cắt, tránh dán nhầm cả đoạn hồ sơ. */
export const NOTE_MAX = 300;

export type TagOption = { code: string; label: string };
export type TagSuggestion = { codes: string[]; unsure: boolean; reason: string };

const SYSTEM = `Bạn chuẩn hoá ghi chú ăn uống tiếng Việt của người bệnh (do người nhà hoặc điều dưỡng gõ tự do) thành nhãn kiêng khem có sẵn trong danh mục.

Quy tắc:
- Chỉ chọn mã có trong danh mục. Không có nhãn phù hợp thì trả danh sách rỗng.
- Đọc kỹ câu phủ định và ngoại lệ: "không kiêng gì nữa", "ăn gì cũng được", "không có yêu cầu gì" nghĩa là không có nhãn nào. "không dùng thịt bò, gà vẫn được" chỉ là kiêng bò.
- "bớt muối", "bớt mặn", "nhạt thôi", "không nêm nhiều" là ăn nhạt. "ít dầu mỡ", "bỏ mỡ, thịt nạc" là không mỡ. Ăn chay một ngày (vd. mùng 1) vẫn là ăn chay.
- Đặt unsure = true khi ghi chú mơ hồ, chỉ "một chút", tạm thời, mâu thuẫn, hoặc nhắc tới thứ không có trong danh mục (vd. dị ứng khác). Khi đó người dùng sẽ tự xem lại.
- reason: một câu ngắn tiếng Việt giải thích vì sao chọn hoặc không chọn.`;

/** Hỏi Claude. Trả null khi ghi chú rỗng, hoặc AI lỗi, từ chối hay trả sai khuôn. */
export async function suggestTags(db: PrismaClient | null, note: string, tags: TagOption[], client?: AiClient): Promise<TagSuggestion | null> {
  const text = note.trim().slice(0, NOTE_MAX);
  if (!text || !tags.length) return null;
  const codes = tags.map((t) => t.code) as [string, ...string[]];
  const catalog = tags.map((t) => `- ${t.code}: ${t.label}`).join("\n");
  const out = await askJson(db, {
    task: "nhan-kieng",
    system: SYSTEM,
    prompt: `Danh mục nhãn:\n${catalog}\n\nGhi chú:\n<ghi_chu>${text}</ghi_chu>`,
    schema: z.object({ codes: z.array(z.enum(codes)), unsure: z.boolean(), reason: z.string() }),
    client,
  });
  if (!out) return null;
  return { codes: [...new Set(out.codes)], unsure: out.unsure, reason: out.reason };
}
