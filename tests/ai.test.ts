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
    expect(aiModel("gan-the", {})).toBe("claude-haiku-5-5");
    expect(aiModel("tom-tat", {})).toBe("claude-sonnet-5-5");
    expect(aiModel("tom-tat", { AI_MODEL_TOM_TAT: "claude-opus-5-5" })).toBe("claude-opus-5-5");
    expect(estimateCost("claude-haiku-5-5", 1_000_000, 1_000_000)).toBeCloseTo(0.6);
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
    expect(f.bodies()[0].model).toBe("claude-haiku-5-5");
    const log = await db.aiCall.findMany();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ task: "gan-the", ok: true, inputTokens: 1000, outputTokens: 200 });
    expect(log[0].costUsd).toBeCloseTo(0.0002);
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
