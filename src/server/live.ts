// Màn hình tự cập nhật khi dữ liệu đổi ở máy khác (người nhà đổi món, điều dưỡng nhận bệnh nhân, bếp đổi thực đơn).
// Trigger trong DB ghi mỗi thay đổi vào live_change theo phạm vi; màn hình hỏi "id mới nhất" của phạm vi mình
// vài giây một lần và chỉ tải lại khi id đổi. Xem migration 20261116200000_tu_cap_nhat.

import type { PrismaClient } from "@prisma/client";

type Db = PrismaClient;

/** Phạm vi: một phòng, một khoa, dữ liệu dùng chung (thực đơn, giờ chốt, danh mục) hoặc mọi thay đổi. */
export type LiveScope = "tat-ca" | "chung" | `khoa:${number}` | `phong:${number}`;
export const SCOPE_RE = /^(tat-ca|chung|khoa:\d{1,9}|phong:\d{1,9})$/;

/** Phạm vi cho màn theo khoa: thay đổi của khoa đó và dữ liệu dùng chung. */
export const deptScopes = (departmentId: number): LiveScope[] => [`khoa:${departmentId}`, "chung"];

/** Giữ nhật ký một ngày; dòng cũ hơn không ai cần (màn nào cũng đã tải lại từ lâu). */
const KEEP = "1 day";

/**
 * Id thay đổi mới nhất của máy khác trong các phạm vi; "0" khi chưa có. Thay đổi do chính máy này lưu (cùng mã máy,
 * xem server/db.ts) không tính, nên máy vừa lưu không thấy báo "Có thay đổi mới từ máy khác".
 * Mỗi phạm vi đọc ngược theo chỉ mục (scope, id) đến dòng đầu tiên không phải của mình.
 */
export async function liveVersion(db: Db, scopes: string[], device: string | null = null): Promise<string> {
  const rows = await db.$queryRaw<{ v: bigint | null }[]>`
    SELECT max(c.id) AS v FROM unnest(${scopes}::text[]) AS s(scope)
    CROSS JOIN LATERAL (
      SELECT id FROM "live_change" WHERE "scope" = s.scope AND "device" IS DISTINCT FROM ${device ?? ""} ORDER BY id DESC LIMIT 1
    ) c`;
  // Thỉnh thoảng dọn dòng cũ, khỏi cần lịch chạy riêng. Xóa mất dòng mới nhất của một phạm vi chỉ làm màn tải lại một lần.
  if (Math.random() < 0.01) await db.$executeRawUnsafe(`DELETE FROM "live_change" WHERE "at" < CURRENT_TIMESTAMP - interval '${KEEP}'`);
  return String(rows[0]?.v ?? 0);
}
