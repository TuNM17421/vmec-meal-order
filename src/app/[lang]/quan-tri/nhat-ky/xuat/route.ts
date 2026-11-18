import ExcelJS from "exceljs";
import { db } from "@/server/db";
import { canAccess } from "@/server/auth";
import { ACTOR_ROLE_LABEL, listActivity } from "@/server/activity";
import { currentStaff } from "@/server/session";
import { vnDayMonth, vnTime, vnToday } from "@/server/time";
import { readFilter } from "../filters";

/** Xuất nhật ký đang lọc ra Excel, để đính kèm báo cáo sự cố. */
export async function GET(request: Request) {
  const staff = await currentStaff();
  if (!staff) return new Response("Chưa đăng nhập", { status: 401 });
  if (!canAccess(staff.role, "admin")) return new Response("Không đủ quyền", { status: 403 });

  const f = readFilter(Object.fromEntries(new URL(request.url).searchParams));
  const { rows, truncated } = await listActivity(db, f);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Nhật ký");
  ws.columns = [
    { header: "Ngày", key: "day", width: 12 },
    { header: "Giờ", key: "time", width: 8 },
    { header: "Loại", key: "cat", width: 16 },
    { header: "Người làm", key: "who", width: 26 },
    { header: "Vai trò", key: "role", width: 14 },
    { header: "Phòng", key: "room", width: 10 },
    { header: "Đối tượng", key: "subject", width: 18 },
    { header: "Nội dung", key: "summary", width: 60 },
    { header: "Chi tiết", key: "details", width: 70 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow({
      day: `${vnDayMonth(r.at)}/${vnToday(r.at).slice(0, 4)}`,
      time: vnTime(r.at),
      cat: r.categoryLabel,
      who: r.actorName ?? "",
      role: ACTOR_ROLE_LABEL[r.actorRole] ?? r.actorRole,
      room: r.roomCode ?? "",
      subject: r.subject ?? "",
      summary: r.summary,
      details: r.details.join("\n"),
    }).alignment = { vertical: "top", wrapText: true };
  }
  if (truncated) ws.addRow({ summary: "Chỉ xuất 500 thao tác mới nhất. Thu hẹp khoảng ngày để xuất đủ." });
  const body = await wb.xlsx.writeBuffer();
  return new Response(body as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="nhat-ky-${f.from}-den-${f.to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
