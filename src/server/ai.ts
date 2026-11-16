// Nền gọi AI dùng chung cho mọi tính năng AI. Nhà cung cấp: OpenAI (Responses API, kết quả theo khuôn JSON).
// Quy tắc:
//  - AI chỉ gợi ý; người duyệt rồi mới lưu. Mọi gợi ý hiện kèm nhãn "AI gợi ý".
//  - Chỉ gửi tên món, mã chế độ ăn, mã kiêng khem, số liệu gộp, hoặc ghi chú đã được người dùng duyệt gửi.
//    Không gửi tên, PID, phòng của người bệnh.
//  - Thiếu OPENAI_API_KEY, hoặc quản trị tắt "Dùng AI gợi ý" ở Cấu hình, thì aiEnabled() = false và mọi phần AI ẩn đi.
//  - Mỗi lần gọi: tối đa 20 giây, thử lại một lần; kết quả theo khuôn zod; ghi nhật ký số token và chi phí ước tính
//    (bảng ai_call, không lưu nội dung).
//  - AI lỗi hoặc từ chối thì trả null, app chạy tiếp như không có AI.
// Không import "server-only" để script (tsx) dùng chung được; chỉ gọi từ server.
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { PrismaClient } from "@prisma/client";
import type { z } from "zod";
import { getSetting, saveSetting } from "./settings";

type Db = PrismaClient;

/**
 * Việc AI làm. Mỗi việc một mô hình; đổi được qua biến môi trường AI_MODEL_<VIỆC> (vd. AI_MODEL_TOM_TAT),
 * hoặc AI_MODEL cho mọi việc. Mặc định: mô hình nhỏ cho việc phân loại, đọc file; mô hình lớn hơn cho tóm tắt.
 */
export type AiTask = "gan-the" | "doc-excel" | "tom-tat" | "nhan-kieng";

const DEFAULT_MODEL: Record<AiTask, string> = {
  "gan-the": "gpt-4.1-mini",
  "doc-excel": "gpt-4.1-mini",
  "nhan-kieng": "gpt-4.1-mini",
  "tom-tat": "gpt-4.1",
};

/**
 * Giá USD cho 1 triệu token (vào, ra), chỉ để ước tính chi phí ở màn Cấu hình. Mô hình không có trong bảng thì
 * lấy từ AI_PRICE (vd. "0.4,1.6"), không có nữa thì tính 0. Kiểm lại giá trên trang của OpenAI khi đổi mô hình.
 */
const PRICE: Record<string, [number, number]> = {
  "gpt-4.1-mini": [0.4, 1.6],
  "gpt-4.1": [2, 8],
};

export function aiModel(task: AiTask, env: Record<string, string | undefined> = process.env): string {
  return env[`AI_MODEL_${task.replace("-", "_").toUpperCase()}`] || env.AI_MODEL || DEFAULT_MODEL[task];
}

const isReasoningModel = (m: string) => /^(gpt-5|o\d)/.test(m);

export function estimateCost(model: string, input: number, output: number, env: Record<string, string | undefined> = process.env): number {
  const custom = env.AI_PRICE?.split(",").map(Number);
  const [i, o] = PRICE[model] ?? (custom?.length === 2 && custom.every(Number.isFinite) ? (custom as [number, number]) : [0, 0]);
  return (input * i + output * o) / 1_000_000;
}

/** Có khóa API trong .env. */
export function aiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.OPENAI_API_KEY;
}

/** Có khóa và quản trị đã bật "Dùng AI gợi ý". */
export async function aiEnabled(db: Db): Promise<boolean> {
  if (!aiConfigured() && !testClient) return false;
  return (await getSetting(db, "aiSuggest")) === "1";
}

export async function setAiEnabled(db: Db, on: boolean): Promise<void> {
  await saveSetting(db, "aiSuggest", on ? "1" : "0");
}

/** Phần client mà app dùng; test thay bằng client giả. */
export type AiClient = Pick<OpenAI, "responses">;

let testClient: AiClient | null = null;
let realClient: OpenAI | null = null;

/** Chỉ dùng trong test: thay client thật bằng client giả (null để bỏ). */
export function setAiClientForTest(c: AiClient | null) {
  testClient = c;
}

function client(): AiClient {
  if (testClient) return testClient;
  realClient ??= new OpenAI({ timeout: 20_000, maxRetries: 1 });
  return realClient;
}

/**
 * Gọi AI, nhận kết quả theo khuôn `schema`. Trả null khi lỗi, quá giờ, bị từ chối hoặc sai khuôn.
 * `db` để ghi nhật ký; truyền null khi chạy ngoài app (script đo).
 */
export async function askJson<S extends z.ZodType>(
  db: Db | null,
  opts: { task: AiTask; system: string; prompt: string; schema: S; maxTokens?: number; effort?: "low" | "medium" | "high"; client?: AiClient },
): Promise<z.infer<S> | null> {
  const model = aiModel(opts.task);
  const started = Date.now();
  let usage = { input: 0, output: 0 };
  let ok = false;
  try {
    const res = await (opts.client ?? client()).responses.parse(
      {
        model,
        instructions: opts.system,
        input: opts.prompt,
        max_output_tokens: opts.maxTokens ?? 4000,
        text: { format: zodTextFormat(opts.schema, "ket_qua") },
        // Mức suy nghĩ chỉ dùng được với mô hình suy luận (gpt-5…, o…); mô hình khác bỏ qua.
        ...(isReasoningModel(model) ? { reasoning: { effort: opts.effort ?? "low" } } : {}),
        // Không lưu yêu cầu ở phía OpenAI.
        store: false,
      },
      { timeout: 20_000, maxRetries: 1 },
    );
    usage = { input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0 };
    // Bị từ chối, hết token giữa chừng hoặc sai khuôn thì output_parsed là null.
    if (res.output_parsed == null) return null;
    ok = true;
    return res.output_parsed as z.infer<S>;
  } catch (e) {
    console.error(`AI ${opts.task}:`, e instanceof Error ? e.message : e);
    return null;
  } finally {
    const costUsd = estimateCost(model, usage.input, usage.output);
    await db?.aiCall
      .create({ data: { task: opts.task, model, ok, inputTokens: usage.input, outputTokens: usage.output, costUsd, ms: Date.now() - started } })
      .catch(() => {});
  }
}

/** Số lần gọi và chi phí ước tính từ đầu tháng (giờ máy chủ), cho màn Cấu hình. */
export async function aiUsageThisMonth(db: Db, now = new Date()): Promise<{ calls: number; failed: number; costUsd: number }> {
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const rows = await db.aiCall.groupBy({ by: ["ok"], where: { at: { gte: from } }, _count: true, _sum: { costUsd: true } });
  return {
    calls: rows.reduce((n, r) => n + r._count, 0),
    failed: rows.find((r) => !r.ok)?._count ?? 0,
    costUsd: rows.reduce((n, r) => n + (r._sum.costUsd ?? 0), 0),
  };
}
