import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { aiEnabled, aiModel, aiUsageThisMonth, askJson, estimateCost, setAiClientForTest, setAiEnabled } from "@/server/ai";
import { db, resetDb } from "./helpers";
import { fakeAi } from "./ai-fake";

const Schema = z.object({ ok: z.boolean() });

describe("nền AI", () => {
  beforeEach(resetDb);
  afterEach(() => setAiClientForTest(null));

  it("chọn mô hình theo việc, đổi được qua biến môi trường", () => {
    expect(aiModel("gan-the", {})).toBe("gpt-4.1-mini");
    expect(aiModel("tom-tat", {})).toBe("gpt-4.1");
    expect(aiModel("tom-tat", { AI_MODEL_TOM_TAT: "gpt-5" })).toBe("gpt-5");
    expect(aiModel("gan-the", { AI_MODEL: "gpt-5-mini" })).toBe("gpt-5-mini");
    expect(estimateCost("gpt-4.1-mini", 1_000_000, 1_000_000, {})).toBeCloseTo(2);
    expect(estimateCost("mo-hinh-la", 1_000_000, 1_000_000, {})).toBe(0);
    expect(estimateCost("mo-hinh-la", 1_000_000, 1_000_000, { AI_PRICE: "0.5,2" })).toBeCloseTo(2.5);
  });

  it("tắt khi chưa có khóa hoặc chưa bật công tắc", async () => {
    expect(await aiEnabled(db)).toBe(false);
    setAiClientForTest(fakeAi(() => ({ ok: true })).client);
    expect(await aiEnabled(db)).toBe(false);
    await setAiEnabled(db, true);
    expect(await aiEnabled(db)).toBe(true);
    await setAiEnabled(db, false);
    expect(await aiEnabled(db)).toBe(false);
  });

  it("trả kết quả theo khuôn và ghi nhật ký không kèm nội dung", async () => {
    const f = fakeAi(() => ({ ok: true }));
    const out = await askJson(db, { task: "gan-the", system: "s", prompt: "p", schema: Schema, client: f.client });
    expect(out).toEqual({ ok: true });
    expect(f.bodies()[0].model).toBe("gpt-4.1-mini");
    // Mô hình không suy luận thì không gửi reasoning; luôn không lưu ở phía OpenAI.
    expect(f.bodies()[0].raw).toMatchObject({ store: false });
    expect(f.bodies()[0].raw.reasoning).toBeUndefined();
    const log = await db.aiCall.findMany();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ task: "gan-the", ok: true, inputTokens: 1000, outputTokens: 200 });
    expect(log[0].costUsd).toBeCloseTo(0.00072);
    expect(await aiUsageThisMonth(db)).toMatchObject({ calls: 1, failed: 0 });
  });

  it("lỗi mạng hoặc từ chối thì trả null, vẫn ghi nhật ký", async () => {
    const boom = fakeAi(() => {
      throw new Error("timeout");
    });
    expect(await askJson(db, { task: "tom-tat", system: "s", prompt: "p", schema: Schema, client: boom.client })).toBeNull();
    const refuse = fakeAi(() => null, "refusal");
    expect(await askJson(db, { task: "tom-tat", system: "s", prompt: "p", schema: Schema, client: refuse.client })).toBeNull();
    expect(await aiUsageThisMonth(db)).toMatchObject({ calls: 2, failed: 2 });
  });
});
