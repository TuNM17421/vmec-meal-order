import { vi } from "vitest";
import type { AiClient } from "@/server/ai";

type Body = { model: string; system: string; messages: { role: string; content: string }[] };

/** Client Claude giả: trả `answer(body)` làm kết quả đã parse. Ném lỗi trong answer để giả lỗi mạng. */
export function fakeAi(answer: (body: Body) => unknown, stop = "end_turn") {
  const parse = vi.fn(async (body: Body) => ({
    parsed_output: answer(body),
    stop_reason: stop,
    usage: { input_tokens: 1000, output_tokens: 200 },
  }));
  return { client: { messages: { parse } } as unknown as AiClient, parse, bodies: () => parse.mock.calls.map((c) => c[0]) };
}
