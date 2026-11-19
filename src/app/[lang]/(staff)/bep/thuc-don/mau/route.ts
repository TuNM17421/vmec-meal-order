import { db } from "@/server/db";
import { canAccess } from "@/server/auth";
import { buildMenuTemplate } from "@/server/menu";
import { currentStaff } from "@/server/session";
import { mondayOf, vnToday } from "@/server/time";
import { getExtracted } from "next-intl/server";

/** Tải file Excel mẫu cho một tuần, điền sẵn thực đơn đang có. */
export async function GET(request: Request) {
  const staff = await currentStaff();
  const t = await getExtracted();
  if (!staff) return new Response(t("Chưa đăng nhập"), { status: 401 });
  if (!canAccess(staff.role, "kitchen")) return new Response(t("Không đủ quyền"), { status: 403 });

  const tuan = new URL(request.url).searchParams.get("tuan");
  const monday = mondayOf(tuan && /^\d{4}-\d{2}-\d{2}$/.test(tuan) ? tuan : vnToday());
  const body = await buildMenuTemplate(db, monday);
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="thuc-don-tuan-${monday}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
