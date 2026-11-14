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
  params: { roomId: number; label: string; dietCode: string; restrictions?: string[]; now?: Date },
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
  const restrictions = await checkRestrictions(db, params.restrictions ?? []);

  const verifyCode = newVerifyCode();
  try {
    const admission = await db.admission.create({
      data: { roomId: room.id, label, dietCode: diet.code, restrictions, verifyCode, admittedAt: params.now ?? new Date() },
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

async function checkRestrictions(db: Db, codes: string[]): Promise<string[]> {
  const unique = [...new Set(codes)];
  if (!unique.length) return [];
  const known = new Set((await db.restrictionTag.findMany({ where: { code: { in: unique } } })).map((t) => t.code));
  const unknown = unique.filter((c) => !known.has(c));
  if (unknown.length) throw new OrderError("INVALID_TAG", "Kiêng khem không hợp lệ", { tags: unknown });
  return unique;
}

async function openAdmission(db: Db, admissionId: number) {
  const admission = await db.admission.findUnique({ where: { id: admissionId } });
  if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
  if (admission.dischargedAt) throw new OrderError("ADMISSION_CLOSED", "Bệnh nhân đã ra viện");
  return admission;
}

/** Ghi kiêng khem của người bệnh. Màn hình đặt món sẽ dùng để cảnh báo món không hợp. */
export async function setRestrictions(db: Db, params: { admissionId: number; restrictions: string[] }) {
  await openAdmission(db, params.admissionId);
  const restrictions = await checkRestrictions(db, params.restrictions);
  await db.admission.update({ where: { id: params.admissionId }, data: { restrictions } });
  return { restrictions };
}

/**
 * Chuyển người bệnh sang phòng trống khác. Các phiếu từ hôm nay trở đi đi theo người bệnh
 * (đổi phòng trên phiếu để PVP mang đúng phòng); phiếu các ngày trước giữ phòng cũ.
 */
export async function transferRoom(
  db: Db,
  params: { admissionId: number; toRoomId: number; now?: Date },
): Promise<{ fromCode: string; toCode: string; movedOrders: number }> {
  const now = params.now ?? new Date();
  const admission = await openAdmission(db, params.admissionId);
  const [from, to] = await Promise.all([
    db.room.findUniqueOrThrow({ where: { id: admission.roomId } }),
    db.room.findUnique({ where: { id: params.toRoomId } }),
  ]);
  if (!to) throw new OrderError("ROOM_NOT_FOUND", "Không tìm thấy phòng");
  if (to.id === from.id) throw new OrderError("ROOM_OCCUPIED", "Người bệnh đang ở phòng này");
  try {
    return await db.$transaction(async (tx) => {
      await tx.admission.update({ where: { id: admission.id }, data: { roomId: to.id } });
      const { count } = await tx.mealOrder.updateMany({
        where: { admissionId: admission.id, serviceDate: { gte: toServiceDate(vnToday(now)) } },
        data: { roomId: to.id },
      });
      return { fromCode: from.code, toCode: to.code, movedOrders: count };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new OrderError("ROOM_OCCUPIED", `Phòng ${to.code} đang có bệnh nhân`);
    }
    throw e;
  }
}

/** Cấp mã mới (ví dụ người nhà quên mã) và mở khóa nếu đang bị khóa vì nhập sai. */
export async function resetVerifyCode(db: Db, params: { admissionId: number }): Promise<{ verifyCode: string }> {
  const admission = await openAdmission(db, params.admissionId);
  const verifyCode = newVerifyCode();
  await db.admission.update({
    where: { id: admission.id },
    data: { verifyCode, codeIssuedAt: new Date(), failedAttempts: 0, lockedUntil: null },
  });
  return { verifyCode };
}

/** Mở khóa mã đặt món (người nhà nhập sai nhiều lần) mà không đổi mã. */
export async function unlockVerifyCode(db: Db, params: { admissionId: number }): Promise<void> {
  const admission = await openAdmission(db, params.admissionId);
  await db.admission.update({ where: { id: admission.id }, data: { failedAttempts: 0, lockedUntil: null } });
}

/**
 * Ghi giờ ra viện dự kiến (người bệnh báo sẽ về). Phòng vẫn mở tới khi điều dưỡng xác nhận ra viện.
 * Truyền null để bỏ giờ đã ghi.
 */
export async function setPlannedDischarge(db: Db, params: { admissionId: number; at: Date | null }): Promise<void> {
  const admission = await openAdmission(db, params.admissionId);
  await db.admission.update({ where: { id: admission.id }, data: { plannedDischargeAt: params.at } });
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
        include: {
          diet: true,
          _count: { select: { orders: { where: fromToday } } },
          orders: { where: { ...fromToday, needsReview: true }, select: { id: true } },
        },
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
      tier: r.tier,
      department: r.department.name,
      admission: a
        ? {
            id: a.id,
            label: a.label,
            dietCode: a.dietCode,
            dietName: a.diet.name,
            verifyCode: a.verifyCode,
            admittedAt: a.admittedAt,
            codeIssuedAt: a.codeIssuedAt,
            plannedDischargeAt: a.plannedDischargeAt,
            lockedUntil: a.lockedUntil && a.lockedUntil > now ? a.lockedUntil : null,
            locked: !!a.lockedUntil && a.lockedUntil > now,
            restrictions: a.restrictions,
            upcomingOrders: a._count.orders,
            needsReview: a.orders.length,
          }
        : null,
      discharged: r.admissions
        .filter((x) => x.dischargedAt)
        .map((x) => ({
          id: x.id,
          label: x.label,
          dietCode: x.dietCode,
          dietName: x.diet.name,
          dischargedAt: x.dischargedAt!,
          upcomingOrders: x._count.orders,
        })),
    };
  });
}
