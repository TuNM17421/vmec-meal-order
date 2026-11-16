// Gợi ý nhãn kiêng khem từ ghi chú ăn uống tự do (đề xuất AI ở báo cáo tuần 2).
// Quy tắc:
//  - Chỉ gửi đúng nội dung ghi chú và danh mục nhãn. Không gửi nhãn bệnh nhân, PID, phòng, khoa hay chế độ ăn.
//  - AI chỉ gợi ý: người dùng tự bấm chọn nhãn rồi mới lưu. AI gắn cờ "không chắc" khi ghi chú mơ hồ.
//  - Tắt mặc định. Chỉ bật khi có ANTHROPIC_API_KEY và AI_GOI_Y_NHAN=1 trong .env (cần người dùng và viện duyệt).
// Không import "server-only" để script đánh giá (tsx) dùng chung được; file này chỉ được gọi từ server.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

export const AI_MODEL = "claude-opus-5-5";
/** Ghi chú dài hơn thì cắt, tránh dán nhầm cả đoạn hồ sơ. */
export const NOTE_MAX = 300;

export type TagOption = { code: string; label: string };
export type TagSuggestion = { codes: string[]; unsure: boolean; reason: string };

export function aiTagsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AI_GOI_Y_NHAN === "1" && !!env.ANTHROPIC_API_KEY;
}

const SYSTEM = `Bạn chuẩn hoá ghi chú ăn uống tiếng Việt của người bệnh (do người nhà hoặc điều dưỡng gõ tự do) thành nhãn kiêng khem có sẵn trong danh mục.

Quy tắc:
- Chỉ chọn mã có trong danh mục. Không có nhãn phù hợp thì trả danh sách rỗng.
- Đọc kỹ câu phủ định và ngoại lệ: "không kiêng gì nữa", "ăn gì cũng được", "không có yêu cầu gì" nghĩa là không có nhãn nào. "không dùng thịt bò, gà vẫn được" chỉ là kiêng bò.
- "bớt muối", "bớt mặn", "nhạt thôi", "không nêm nhiều" là ăn nhạt. "ít dầu mỡ", "bỏ mỡ, thịt nạc" là không mỡ. Ăn chay một ngày (vd. mùng 1) vẫn là ăn chay.
- Đặt unsure = true khi ghi chú mơ hồ, chỉ "một chút", tạm thời, mâu thuẫn, hoặc nhắc tới thứ không có trong danh mục (vd. dị ứng khác). Khi đó người dùng sẽ tự xem lại.
- reason: một câu ngắn tiếng Việt giải thích vì sao chọn hoặc không chọn.`;

/** Hỏi Claude. Trả null khi ghi chú rỗng, hoặc Claude từ chối hay trả sai khuôn. */
export async function suggestTags(note: string, tags: TagOption[], client: Anthropic = new Anthropic()): Promise<TagSuggestion | null> {
  const text = note.trim().slice(0, NOTE_MAX);
  if (!text || !tags.length) return null;
  const codes = tags.map((t) => t.code) as [string, ...string[]];
  const Schema = z.object({
    codes: z.array(z.enum(codes)),
    unsure: z.boolean(),
    reason: z.string(),
  });
  const catalog = tags.map((t) => `- ${t.code}: ${t.label}`).join("\n");
  const res = await client.messages.parse({
    model: AI_MODEL,
    max_tokens: 4000,
    system: SYSTEM,
    messages: [{ role: "user", content: `Danh mục nhãn:\n${catalog}\n\nGhi chú:\n<ghi_chu>${text}</ghi_chu>` }],
    output_config: { effort: "low", format: zodOutputFormat(Schema) },
  });
  const out = res.parsed_output;
  if (res.stop_reason === "refusal" || !out) return null;
  return { codes: [...new Set(out.codes)], unsure: out.unsure, reason: out.reason };
}
