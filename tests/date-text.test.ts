import { describe, expect, it } from "vitest";
import { maskDateText, parseDateText } from "@/app/[lang]/_components/date-text";

const p = (s: string) => parseDateText(s, "1906-01-01", "2026-11-30");
const typed = (keys: string) => [...keys].reduce((s, k) => maskDateText(s, s + k, true), "");

describe("gõ ngày dd/mm/yyyy", () => {
  it("luôn đọc ngày trước, tháng sau", () => {
    for (const s of ["05/03/1980", "5/3/1980", "05-03-1980", "05.03.1980", "05031980", "1980-03-05", " 05/03/1980 "]) expect(p(s)).toEqual({ iso: "1980-03-05" });
  });
  it("chặn ngày không có thật, tương lai, quá xa, thiếu", () => {
    for (const s of ["31/02/1990", "29/02/2025", "00/01/1990", "01/13/1990", "01/01/0050"]) expect(p(s)).toEqual({ error: "invalid" });
    expect(p("29/02/2024")).toEqual({ iso: "2024-02-29" });
    expect(p("30/11/2026")).toEqual({ iso: "2026-11-30" });
    expect(p("01/12/2026")).toEqual({ error: "future" });
    expect(p("31/12/1905")).toEqual({ error: "tooOld" });
    for (const s of ["05/03/80", "05/03", "5", "abc"]) expect(p(s)).toEqual({ error: "incomplete" });
    expect(p("  ")).toEqual({ error: "empty" });
  });
  it("tự thêm dấu /", () => {
    for (const k of ["05031980", "05/03/1980"]) expect(typed(k)).toBe("05/03/1980");
    expect(typed("5/3/1980")).toBe("5/3/1980");
    expect(maskDateText("05/", "05", true)).toBe("05");
    expect(maskDateText("05", "051", true)).toBe("05/1");
    expect(maskDateText("05/03/1980", "15/03/1980", false)).toBe("15/03/1980");
  });
});
