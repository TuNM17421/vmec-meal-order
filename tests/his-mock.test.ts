import { describe, expect, it } from "vitest";
import { hisLookup } from "@/server/his-mock";

describe("HIS giả lập", () => {
  it("PID mẫu trả đúng bản ghi; PID bắt đầu bằng 9 thì không có; PID khác ra người giả cố định", async () => {
    expect(await hisLookup("240000002")).toEqual({ pid: "240000002", name: "Trần Thị Mẫu", gender: "NU", birthDate: "1972-11-05" });
    expect(await hisLookup("912345678")).toBeNull();
    expect(await hisLookup("12345678")).toBeNull();
    expect(await hisLookup("12345678A")).toBeNull();
    const a = await hisLookup("123456789");
    expect(a).toEqual(await hisLookup("123456789"));
    expect(a?.birthDate).toMatch(/^(19[4-9]\d|200\d)-\d{2}-\d{2}$/);
    expect(new Date(`${a!.birthDate}T00:00:00Z`).toISOString().slice(0, 10)).toBe(a!.birthDate);
  });
});
