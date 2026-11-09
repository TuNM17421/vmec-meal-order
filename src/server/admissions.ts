// Nhập viện, đổi chế độ ăn, ra viện, cấp lại mã xác thực: màn hình điều dưỡng.
// Ra viện và đổi chế độ ăn dùng quy tắc trong orders.ts (ra viện không tự hủy phiếu; đổi chế độ ăn đánh dấu phiếu cần xem lại).

import { randomInt } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { OrderError } from "./errors";
import { toServiceDate, vnToday } from "./time";

type Db = PrismaClient;

/**
 * Giai đoạn 1 chỉ cho nhập nhãn mock "Bệnh nhân A", "Bệnh nhân AB"…
 * Chặn ngay ở máy chủ để không ai lỡ nhập tên thật.
 */
export const MOCK_LABEL_RE = /^Bệnh nhân [A-Z]{1,3}$/u;

export function newVerifyCode(): string {
  return String(randomInt(0, 10000)).padStart(4, "0");
}

export async function admitPatient(
  db: Db,
  params: { roomId: number; label: string; dietCode: string; now?: Date },
): Promise<{ admissionId: number; verifyCode: string }> {
  const label = params.label.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!MOCK_LABEL_RE.test(label)) {
    throw new OrderError(
      "INVALID_LABEL",
      'Giai đoạn thử chỉ nhập nhãn dạng "Bệnh nhân A" (chữ in hoa A–Z). Không nhập tên thật.',
    );
  }
  const [room, diet] = await Promise.all([
    db.room.findUnique({ where: { id: params.roomId } }),
    db.dietCode.findUnique({ where: { code: params.dietCode } }),
  ]);
  if (!room) throw new OrderError("ROOM_NOT_FOUND", "Không tìm thấy phòng");
  if (!diet) throw new OrderError("DIET_NOT_FOUND", "Không có chế độ ăn này");

  const verifyCode = newVerifyCode();
  try {
    const admission = await db.admission.create({
      data: { roomId: room.id, label, dietCode: diet.code, verifyCode, admittedAt: params.now ?? new Date() },
    });
    return { admissionId: admission.id, verifyCode };
  } catch (e) {
    // Index có điều kiện admission_one_open_per_room: mỗi phòng một lượt nằm viện đang mở.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new OrderError("ROOM_OCCUPIED", `Phòng ${room.code} đang có bệnh nhân. Cho ra viện trước khi nhận người mới.`);
    }
    throw e;
  }
}

/** Cấp mã mới (ví dụ người nhà quên mã) và mở khóa nếu đang bị khóa vì nhập sai. */
export async function resetVerifyCode(db: Db, params: { admissionId: number }): Promise<{ verifyCode: string }> {
  const admission = await db.admission.findUnique({ where: { id: params.admissionId } });
  if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
  if (admission.dischargedAt) throw new OrderError("ADMISSION_CLOSED", "Bệnh nhân đã ra viện");
  const verifyCode = newVerifyCode();
  await db.admission.update({
    where: { id: admission.id },
    data: { verifyCode, failedAttempts: 0, lockedUntil: null },
  });
  return { verifyCode };
}

/**
 * Danh sách phòng theo khoa, kèm lượt nằm viện đang mở (nếu có) và lượt đã ra viện
 * nhưng còn phiếu từ hôm nay trở đi (để điều dưỡng hủy khi người bệnh nhắc).
 */
export async function wardRooms(db: Db, params: { departmentId?: number; now?: Date }) {
  const now = params.now ?? new Date();
  const fromToday = { status: "OPEN" as const, serviceDate: { gte: toServiceDate(vnToday(now)) } };
  const rooms = await db.room.findMany({
    where: params.departmentId ? { departmentId: params.departmentId } : undefined,
    include: {
      department: true,
      admissions: {
        where: { OR: [{ dischargedAt: null }, { orders: { some: fromToday } }] },
        include: { diet: true, _count: { select: { orders: { where: fromToday } } } },
        orderBy: { admittedAt: "desc" },
      },
    },
    orderBy: { code: "asc" },
  });
  return rooms.map((r) => {
    const a = r.admissions.find((x) => !x.dischargedAt);
    return {
      roomId: r.id,
      roomCode: r.code,
      department: r.department.name,
      admission: a
        ? {
            id: a.id,
            label: a.label,
            dietCode: a.dietCode,
            dietName: a.diet.name,
            verifyCode: a.verifyCode,
            admittedAt: a.admittedAt,
            locked: !!a.lockedUntil && a.lockedUntil > now,
            upcomingOrders: a._count.orders,
          }
        : null,
      discharged: r.admissions
        .filter((x) => x.dischargedAt)
        .map((x) => ({ id: x.id, label: x.label, upcomingOrders: x._count.orders })),
    };
  });
}
