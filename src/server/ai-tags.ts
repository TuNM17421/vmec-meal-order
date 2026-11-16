// Gợi ý nhãn kiêng khem từ ghi chú ăn uống tự do (đề xuất AI ở báo cáo tuần 2).
// Quy tắc:
//  - Chỉ gửi đúng nội dung ghi chú và danh mục nhãn. Không gửi nhãn bệnh nhân, PID, phòng, khoa hay chế độ ăn.
//  - AI chỉ gợi ý: người dùng tự bấm chọn nhãn rồi mới lưu. AI gắn cờ "không chắc" khi ghi chú mơ hồ.
//  - Tắt mặc định. Chỉ bật khi có OPENAI_API_KEY và AI_GOI_Y_NHAN=1 trong .env (cần người dùng và viện duyệt).
// Không import "server-only" để script đánh giá (tsx) dùng chung được; file này chỉ được gọi từ server.
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";

export const AI_MODEL = process.env.AI_MODEL || "gpt-4.1-mini";
/** Ghi chú dài hơn thì cắt, tránh dán nhầm cả đoạn hồ sơ. */
export const NOTE_MAX = 300;

export type TagOption = { code: string; label: string };
export type TagSuggestion = { codes: string[]; unsure: boolean; reason: string };

export function aiTagsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AI_GOI_Y_NHAN === "1" && !!env.OPENAI_API_KEY;
}

const SYSTEM = `Bạn chuẩn hoá ghi chú ăn uống tiếng Việt của người bệnh (do người nhà hoặc điều dưỡng gõ tự do) thành nhãn kiêng khem có sẵn trong danh mục.

Quy tắc:
- Chỉ chọn mã có trong danh mục. Không có nhãn phù hợp thì trả danh sách rỗng.
- Đọc kỹ câu phủ định và ngoại lệ: "không kiêng gì nữa", "ăn gì cũng được", "không có yêu cầu gì" nghĩa là không có nhãn nào. "không dùng thịt bò, gà vẫn được" chỉ là kiêng bò.
- "bớt muối", "bớt mặn", "nhạt thôi", "không nêm nhiều" là ăn nhạt. "ít dầu mỡ", "bỏ mỡ, thịt nạc" là không mỡ. Ăn chay một ngày (vd. mùng 1) vẫn là ăn chay.
- Đặt unsure = true khi ghi chú mơ hồ, chỉ "một chút", tạm thời, mâu thuẫn, hoặc nhắc tới thứ không có trong danh mục (vd. dị ứng khác). Khi đó người dùng sẽ tự xem lại.
- reason: một câu ngắn tiếng Việt giải thích vì sao chọn hoặc không chọn.`;

/** Hỏi OpenAI. Trả null khi ghi chú rỗng, hoặc mô hình từ chối hay trả sai khuôn. */
export async function suggestTags(note: string, tags: TagOption[], client: Pick<OpenAI, "responses"> = new OpenAI({ timeout: 20_000, maxRetries: 1 })): Promise<TagSuggestion | null> {
  const text = note.trim().slice(0, NOTE_MAX);
  if (!text || !tags.length) return null;
  const codes = tags.map((t) => t.code) as [string, ...string[]];
  const Schema = z.object({
    codes: z.array(z.enum(codes)),
    unsure: z.boolean(),
    reason: z.string(),
  });
  const catalog = tags.map((t) => `- ${t.code}: ${t.label}`).join("\n");
  const res = await client.responses.parse({
    model: AI_MODEL,
    instructions: SYSTEM,
    input: `Danh mục nhãn:\n${catalog}\n\nGhi chú:\n<ghi_chu>${text}</ghi_chu>`,
    max_output_tokens: 2000,
    text: { format: zodTextFormat(Schema, "nhan_kieng") },
    store: false,
  });
  const out = res.output_parsed;
  if (!out) return null;
  return { codes: [...new Set(out.codes)], unsure: out.unsure, reason: out.reason };
}
