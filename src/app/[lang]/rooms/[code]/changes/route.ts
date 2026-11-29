import { db } from "@/server/db";
import { currentDevice } from "@/server/device-id";
import { liveVersion } from "@/server/live";
import { currentPatient } from "@/server/patient-session";

/**
 * Id thay đổi mới nhất cho trang người nhà. Nằm dưới /rooms/[code] để trình duyệt gửi kèm cookie phiên của phòng.
 * Theo dõi phòng này và dữ liệu dùng chung (thực đơn, giờ chốt).
 */
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code: ma } = await params;
  const [patient, room] = await Promise.all([currentPatient(ma), db.room.findUnique({ where: { qrToken: ma }, select: { id: true } })]);
  if (!patient || !room) return new Response(null, { status: 401 });
  return Response.json({ v: await liveVersion(db, [`phong:${room.id}`, "chung"], await currentDevice()) }, { headers: { "Cache-Control": "no-store" } });
}
