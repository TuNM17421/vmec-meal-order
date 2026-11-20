import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { aiReadMenu, menuRowsSchema } from "@/server/ai-excel";
import { parseMenuWorkbook, workbookText } from "@/server/menu";
import { fakeAi, sentData } from "./ai-fake";

async function xlsx(rows: (string | Date | null)[][]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Thực đơn tuần");
  for (const r of rows) ws.addRow(r);
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as unknown as ArrayLike<number>).buffer;
}

// Bố cục lạ: món theo hàng, các ngày theo cột nhưng không có chữ "Ngày".
const ODD: (string | Date | null)[][] = [
  ["THỰC ĐƠN BỆNH VIỆN TUẦN 49"],
  [null, "Thứ 2 (01/12)", "Thứ 3 (02/12)"],
  ["Sáng", "Phở gà", "Cháo thịt + Bánh mì"],
  ["Bữa phụ", "Sữa chua", "Chè"],
];

describe("AI đọc file Excel sai mẫu", () => {
  it("bộ đọc thường không nhận ra bố cục; chữ trong ô gửi cho AI kèm số dòng", async () => {
    const data = await xlsx(ODD);
    expect((await parseMenuWorkbook(data)).errors[0].message).toMatch(/Không thấy dòng tiêu đề/);
    const t = await workbookText(data);
    expect(t).toEqual([{ sheet: "Thực đơn tuần", text: expect.stringContaining("3\tSáng\tPhở gà\tCháo thịt + Bánh mì") }]);
  });

  it("nhận dòng từ AI, bỏ ngày sai và tên rỗng", async () => {
    const f = fakeAi(() => ({
      items: [
        { row: 3, date: "2026-12-01", meal: "SANG", track: "CHUNG", dish: "Phở  gà" },
        { row: 3, date: "2026-12-02", meal: "SANG", track: "CHUNG", dish: "Cháo thịt" },
        { row: 3, date: "2026-12-02", meal: "SANG", track: "CHUNG", dish: "Bánh mì" },
        { row: 3, date: "2026-02-30", meal: "SANG", track: "CHUNG", dish: "Món ngày sai" },
        { row: 3, date: "2026-12-02", meal: "SANG", track: "CHUNG", dish: "  " },
      ],
    }));
    const read = await aiReadMenu(null, await xlsx(ODD), { client: f.client });
    expect(read?.dropped).toEqual([]);
    expect(read?.rows).toEqual([
      { row: 3, serviceDate: "2026-12-01", meal: "SANG", track: "CHUNG", dishName: "Phở gà" },
      { row: 3, serviceDate: "2026-12-02", meal: "SANG", track: "CHUNG", dishName: "Cháo thịt" },
      { row: 3, serviceDate: "2026-12-02", meal: "SANG", track: "CHUNG", dishName: "Bánh mì" },
    ]);
    expect(f.bodies()[0].model).toBe("gpt-4.1-mini");
    expect(sentData(f.bodies()[0])).toContainEqual(expect.objectContaining({ trang: "Thực đơn tuần" }));
  });

  it("dòng gửi lại từ trình duyệt khi đăng được kiểm lại", () => {
    expect(menuRowsSchema.safeParse([{ row: 1, serviceDate: "2026-12-01", meal: "SANG", track: "CHUNG", dishName: "Phở" }]).success).toBe(true);
    expect(menuRowsSchema.safeParse([{ row: 1, serviceDate: "2026-13-01", meal: "SANG", track: "CHUNG", dishName: "Phở" }]).success).toBe(false);
    expect(menuRowsSchema.safeParse([{ row: 1, serviceDate: "2026-12-01", meal: "PHU", track: "CHUNG", dishName: "Phở" }]).success).toBe(false);
  });

  it("AI lỗi thì trả null", async () => {
    const f = fakeAi(() => {
      throw new Error("quá giờ");
    });
    expect(await aiReadMenu(null, await xlsx(ODD), { client: f.client })).toBeNull();
  });
});
