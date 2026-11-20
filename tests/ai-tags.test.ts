import { describe, expect, it } from "vitest";
import { suggestTags } from "@/server/ai-tags";
import { fakeAi, sentData } from "./ai-fake";

const TAGS = [
  { code: "KIENG_BO", label: "Kiêng bò" },
  { code: "AN_NHAT", label: "Ăn nhạt" },
];

describe("gợi ý nhãn kiêng khem từ ghi chú", () => {
  it("chỉ gửi nội dung ghi chú và danh mục nhãn", async () => {
    const f = fakeAi(() => ({ codes: ["KIENG_BO", "KIENG_BO"], unsure: false, reason: "Không ăn bò" }));
    const r = await suggestTags(null, "  không ăn bò  ", TAGS, f.client);
    expect(r).toEqual({ codes: ["KIENG_BO"], unsure: false, reason: "Không ăn bò" });
    const body = f.bodies()[0];
    expect(body.messages).toHaveLength(1);
    expect(sentData(body)).toEqual({ danh_muc: [{ ma: "KIENG_BO", nhan: "Kiêng bò" }, { ma: "AN_NHAT", nhan: "Ăn nhạt" }], ghi_chu: "không ăn bò" });
  });

  it("ghi chú rỗng thì không gọi AI; từ chối thì trả null", async () => {
    const a = fakeAi(() => null);
    expect(await suggestTags(null, "   ", TAGS, a.client)).toBeNull();
    expect(a.parse).not.toHaveBeenCalled();
    const b = fakeAi(() => null, "refusal");
    expect(await suggestTags(null, "ăn nhạt", TAGS, b.client)).toBeNull();
  });

  it("cắt ghi chú quá dài", async () => {
    const f = fakeAi(() => ({ codes: [], unsure: false, reason: "" }));
    await suggestTags(null, "a".repeat(1000), TAGS, f.client);
    expect(sentData<{ ghi_chu: string }>(f.bodies()[0]).ghi_chu).toBe("a".repeat(300));
  });
});
