import { vi } from "vitest";
import type { AiClient } from "@/server/ai";

/** Yêu cầu gửi đi, đưa về dạng gọn để test đọc: system = instructions, messages[0].content = input. */
type Body = { model: string; system: string; messages: { role: string; content: string }[]; raw: Record<string, unknown> };

/** Client AI giả (thay OpenAI Responses API): trả `answer(body)` làm kết quả đã parse. Ném lỗi trong answer để giả lỗi mạng. */
/** stop = "refusal": giả AI từ chối (output_parsed null). */
export function fakeAi(answer: (body: Body) => unknown, stop: "end_turn" | "refusal" = "end_turn") {
  const refused = stop === "refusal";
  const norm = (raw: Record<string, unknown>): Body => ({
    model: String(raw.model),
    system: String(raw.instructions ?? ""),
    messages: [{ role: "user", content: String(raw.input ?? "") }],
    raw,
  });
  const parse = vi.fn(async (raw: Record<string, unknown>) => ({
    output_parsed: refused ? null : answer(norm(raw)),
    usage: { input_tokens: 1000, output_tokens: 200 },
  }));
  return { client: { responses: { parse } } as unknown as AiClient, parse, bodies: () => parse.mock.calls.map((c) => norm(c[0])) };
}

/** Dữ liệu JSON app gửi trong tin nhắn (dataJson): phần sau dòng đầu. */
export function sentData<T = unknown>(body: Body): T {
  const c = body.messages[0].content;
  return JSON.parse(c.slice(c.indexOf("\n") + 1)) as T;
}
