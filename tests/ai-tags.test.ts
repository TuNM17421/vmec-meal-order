import { describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { aiTagsEnabled, suggestTags } from "@/server/ai-tags";

const TAGS = [
  { code: "KIENG_BO", label: "Kiêng bò" },
  { code: "AN_NHAT", label: "Ăn nhạt" },
];

function fake(out: unknown, stop = "end_turn") {
  const parse = vi.fn().mockResolvedValue({ parsed_output: out, stop_reason: stop });
  return { client: { messages: { parse } } as unknown as Anthropic, parse };
}

describe("gợi ý nhãn kiêng khem", () => {
  it("tắt khi thiếu key hoặc chưa bật cờ", () => {
    expect(aiTagsEnabled({ AI_GOI_Y_NHAN: "1" })).toBe(false);
    expect(aiTagsEnabled({ ANTHROPIC_API_KEY: "x" })).toBe(false);
    expect(aiTagsEnabled({ ANTHROPIC_API_KEY: "x", AI_GOI_Y_NHAN: "1" })).toBe(true);
  });

  it("chỉ gửi nội dung ghi chú và danh mục nhãn", async () => {
    const { client, parse } = fake({ codes: ["KIENG_BO", "KIENG_BO"], unsure: false, reason: "Không ăn bò" });
    const r = await suggestTags("  không ăn bò  ", TAGS, client);
    expect(r).toEqual({ codes: ["KIENG_BO"], unsure: false, reason: "Không ăn bò" });
    const body = parse.mock.calls[0][0];
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].content).toContain("<ghi_chu>không ăn bò</ghi_chu>");
    expect(body.messages[0].content).toContain("KIENG_BO: Kiêng bò");
  });

  it("ghi chú rỗng thì không gọi AI; từ chối thì trả null", async () => {
    const a = fake(null);
    expect(await suggestTags("   ", TAGS, a.client)).toBeNull();
    expect(a.parse).not.toHaveBeenCalled();
    const b = fake({ codes: [], unsure: true, reason: "" }, "refusal");
    expect(await suggestTags("ăn nhạt", TAGS, b.client)).toBeNull();
  });

  it("cắt ghi chú quá dài", async () => {
    const { client, parse } = fake({ codes: [], unsure: false, reason: "" });
    await suggestTags("a".repeat(1000), TAGS, client);
    expect(parse.mock.calls[0][0].messages[0].content).toContain(`<ghi_chu>${"a".repeat(300)}</ghi_chu>`);
  });
});
