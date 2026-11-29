import ExcelJS from "exceljs";
import { db } from "@/server/db";
import { canAccess } from "@/server/auth";
import { ACTOR_ROLE_LABEL, listActivity } from "@/server/activity";
import { currentStaff } from "@/server/session";
import { vnDayMonth, vnTime, vnToday } from "@/server/time";
import { readFilter } from "@/app/[lang]/(staff)/admin/activity-logs/filters";
import { getExtracted, getLocale } from "next-intl/server";
import { tr } from "@/i18n/server-text";

/** Xuất nhật ký đang lọc ra Excel, để đính kèm báo cáo sự cố. */
export async function GET(request: Request) {
  const t = await getExtracted();
  const locale = await getLocale();
  const x = (s: string) => tr(locale, s);
  const staff = await currentStaff();
  if (!staff) return new Response(t("Chưa đăng nhập"), { status: 401 });
  if (!canAccess(staff.role, "admin")) return new Response(t("Không đủ quyền"), { status: 403 });

  const f = readFilter(Object.fromEntries(new URL(request.url).searchParams));
  const { rows, truncated } = await listActivity(db, f);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(t("Nhật ký"));
  ws.columns = [
    { header: t("Ngày"), key: "day", width: 12 },
    { header: t("Giờ"), key: "time", width: 8 },
    { header: t("Loại"), key: "cat", width: 16 },
    { header: t("Người làm"), key: "who", width: 26 },
    { header: t("Vai trò"), key: "role", width: 14 },
    { header: t("Phòng"), key: "room", width: 10 },
    { header: t("Đối tượng"), key: "subject", width: 18 },
    { header: t("Nội dung"), key: "summary", width: 60 },
    { header: t("Chi tiết"), key: "details", width: 70 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow({
      day: `${vnDayMonth(r.at)}/${vnToday(r.at).slice(0, 4)}`,
      time: vnTime(r.at),
      cat: x(r.categoryLabel),
      who: r.actorName ? x(r.actorName) : "",
      role: x(ACTOR_ROLE_LABEL[r.actorRole] ?? r.actorRole),
      room: r.roomCode ?? "",
      subject: r.subject ? x(r.subject) : "",
      summary: x(r.summary),
      details: r.details.map(x).join("\n"),
    }).alignment = { vertical: "top", wrapText: true };
  }
  if (truncated) ws.addRow({ summary: t("Chỉ xuất 500 thao tác mới nhất. Thu hẹp khoảng ngày để xuất đủ.") });
  const body = await wb.xlsx.writeBuffer();
  return new Response(body as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${locale === "en" ? `activity-${f.from}-to-${f.to}` : `nhat-ky-${f.from}-den-${f.to}`}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
