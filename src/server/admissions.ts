// Nhập viện, đổi chế độ ăn, ra viện, cấp lại mã xác thực: màn hình điều dưỡng.
// Ra viện và đổi chế độ ăn dùng quy tắc trong orders.ts (ra viện không tự hủy phiếu; đổi chế độ ăn đánh dấu phiếu cần xem lại).

import { randomInt } from "node:crypto";
import { Prisma, type Gender, type Meal, type PrismaClient } from "@prisma/client";
import { OrderError } from "./errors";
import { audit, auditOp, whoIs, type Actor } from "./audit";
import { toServiceDate, vnToday } from "./time";
import { blindIndex } from "./field-crypto";

type Db = PrismaClient;

/**
 * Giai đoạn 1 chỉ cho nhập nhãn mock "Bệnh nhân A", "Bệnh nhân AB"…
 * Chặn ngay ở máy chủ để không ai lỡ nhập tên thật.
 */
export const MOCK_LABEL_RE = /^Bệnh nhân [A-Z]{1,3}$/u;

/** Mã ngẫu nhiên, khác các mã trong except (mã đang dùng, mã theo PID) để "Cấp mã mới" luôn ra mã khác. */
export function newVerifyCode(except: (string | null | undefined)[] = []): string {
  for (;;) {
    const code = String(randomInt(0, 10000)).padStart(4, "0");
    if (!except.includes(code)) return code;
  }
}

/**
 * Mã ban đầu khi nhận bệnh nhân: 4 chữ số cuối của PID, để người nhà dễ nhớ (phòng một người, cửa đóng).
 * PID có ít hơn 4 chữ số thì không có mã theo PID. Cấp mã mới thì chuyển sang mã ngẫu nhiên.
 */
export function pidVerifyCode(pid: string | null | undefined): string | null {
  const digits = (pid ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/** Mã đang dùng có phải 4 số cuối PID không (để màn nhập mã và màn điều dưỡng ghi đúng lời hướng dẫn). */
export function isPidCode(a: { pid: string | null; verifyCode: string }): boolean {
  return pidVerifyCode(a.pid) === a.verifyCode;
}

/**
 * PID nhập tay hoặc quét mã vạch (máy quét gõ như bàn phím): đúng 9 chữ số.
 * Đây là dữ liệu thật của người bệnh, chỉ nằm trong DB trên máy chạy hệ thống.
 */
export const PID_RE = /^\d{9}$/;
export const GENDER_LABEL: Record<Gender, string> = { NAM: "Nam", NU: "Nữ" };

export type PatientInfo = { label: string; pid: string; fullName: string; gender: Gender; birthDate: string };

/** Họ tên: chữ cái (có dấu), khoảng trắng, dấu nháy, gạch nối, dấu chấm; 2 đến 80 ký tự. */
export const FULL_NAME_RE = /^[\p{L}][\p{L}\p{M} .'-]{1,79}$/u;

/** Chuẩn hóa và kiểm tra nhãn, PID, họ tên, giới tính, ngày sinh (YYYY-MM-DD). */
export function checkPatientInfo(
  input: { label: string; pid: string; fullName: string; gender: string; birthDate: string },
  today = vnToday(),
): PatientInfo {
  const label = input.label.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!MOCK_LABEL_RE.test(label)) {
    throw new OrderError(
      "INVALID_LABEL",
      'Giai đoạn thử chỉ nhập nhãn dạng "Bệnh nhân A" (chữ in hoa A–Z). Không nhập tên thật.',
    );
  }
  const pid = input.pid.replace(/\s+/g, "");
  if (!PID_RE.test(pid)) throw new OrderError("INVALID_PID", "PID gồm đúng 9 chữ số");
  const fullName = input.fullName.normalize("NFC").trim().replace(/\s+/g, " ");
  if (!fullName) throw new OrderError("INVALID_PATIENT", "Chưa nhập họ tên");
  if (!FULL_NAME_RE.test(fullName)) throw new OrderError("INVALID_PATIENT", "Họ tên chỉ gồm chữ cái và khoảng trắng, 2 đến 80 ký tự");
  if (input.gender !== "NAM" && input.gender !== "NU") throw new OrderError("INVALID_PATIENT", "Chưa chọn giới tính");
  const d = input.birthDate.trim();
  const t = /^\d{4}-\d{2}-\d{2}$/.test(d) ? toServiceDate(d) : null;
  const valid = !!t && !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
  const minDate = `${Number(today.slice(0, 4)) - 120}${today.slice(4)}`;
  if (!valid || d > today || d < minDate) throw new OrderError("INVALID_PATIENT", "Ngày sinh không hợp lệ");
  return { label, pid, fullName, gender: input.gender, birthDate: d };
}

export async function admitPatient(
  db: Db,
  params: { roomId: number; label: string; pid: string; fullName: string; gender: string; birthDate: string; dietCode: string; restrictions?: string[]; now?: Date; by?: Actor },
): Promise<{ admissionId: number; verifyCode: string }> {
  const info = checkPatientInfo(params);
  const [room, diet, sameFile] = await Promise.all([
    db.room.findUnique({ where: { id: params.roomId } }),
    db.dietCode.findUnique({ where: { code: params.dietCode } }),
    openByPid(db, info.pid),
  ]);
  if (!room) throw new OrderError("ROOM_NOT_FOUND", "Không tìm thấy phòng");
  if (!room.active) throw new OrderError("ROOM_INACTIVE", `Phòng ${room.code} đang ngừng dùng`);
  if (!diet) throw new OrderError("DIET_NOT_FOUND", "Không có chế độ ăn này");
  if (sameFile) throw pidBusy(info.pid, sameFile.room.code);
  const restrictions = await checkRestrictions(db, params.restrictions ?? []);

  const verifyCode = pidVerifyCode(info.pid) ?? newVerifyCode();
  const who = await whoIs(db, params.by);
  try {
    return await db.$transaction(async (tx) => {
    const admission = await tx.admission.create({
      data: {
        roomId: room.id,
        label: info.label,
        pid: info.pid,
        fullName: info.fullName,
        gender: info.gender,
        birthDate: info.birthDate,
        dietCode: diet.code,
        restrictions,
        verifyCode,
        admittedAt: params.now ?? new Date(),
      },
    });
    await audit(tx, who, {
      category: "ADMISSION",
      action: "ADMIT",
      summary: `Nhận ${info.label} vào phòng ${room.code}, chế độ ăn ${diet.code}`,
      subject: info.label,
      roomCode: room.code,
      admissionId: admission.id,
      after: { dietCode: diet.code, restrictions },
    });
    return { admissionId: admission.id, verifyCode };
    });
  } catch (e) {
    // Index có điều kiện: mỗi phòng một lượt nằm viện đang mở (admission_one_open_per_room), mỗi PID một lượt (admission_one_open_per_pid).
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const other = await openByPid(db, info.pid);
      if (other) throw pidBusy(info.pid, other.room.code);
      throw new OrderError("ROOM_OCCUPIED", `Phòng ${room.code} đang có bệnh nhân. Cho ra viện trước khi nhận người mới.`);
    }
    throw e;
  }
}

/** Lý do chọn sẵn, không gõ tự do: nhật ký lưu chữ trần nên không để lọt họ tên, PID. */
export const EDIT_REASON: Record<string, string> = { TYPO: "gõ sai khi nhận", SCAN: "quét nhầm mã vạch", REPORTED: "người bệnh, người nhà báo lại" };
export const GRANT_REASON: Record<string, string> = { STILL_WRONG: "lần sửa trước vẫn sai", NEW_INFO: "có thông tin xác minh mới" };
const FIELD_NAME = { fullName: "họ tên", pid: "PID", gender: "giới tính", birthDate: "ngày sinh" } as const;

/**
 * Sửa thông tin điều dưỡng nhập sai. Mỗi lượt nằm viện một lần (infoEditsLeft), trừ lượt bằng lệnh cập nhật có điều kiện
 * nên hai máy cùng bấm chỉ một máy được. Lỗi hoặc không đổi gì thì không mất lượt.
 * Mã đặt món đang theo PID thì đổi theo PID mới (người nhà nhập lại); mã ngẫu nhiên giữ nguyên.
 */
export async function correctPatient(
  db: Db,
  params: { admissionId: number; pid: string; fullName: string; gender: string; birthDate: string; reason: string; now?: Date; by?: Actor },
): Promise<{ newCode: string | null }> {
  const a = await openAdmission(db, params.admissionId);
  if (!Object.hasOwn(EDIT_REASON, params.reason)) throw new OrderError("REASON_REQUIRED", "Chưa chọn lý do sửa");
  // Nhãn không sửa ở đây; lượt seed có nhãn ngoài dạng mẫu nên kiểm tra với một nhãn hợp lệ.
  const { pid, fullName, gender, birthDate } = checkPatientInfo({ ...params, label: "Bệnh nhân A" });
  const info = { fullName, pid, gender, birthDate };
  const fields = (Object.keys(FIELD_NAME) as (keyof typeof FIELD_NAME)[]).filter((k) => info[k] !== a[k]);
  if (!fields.length) throw new OrderError("NO_CHANGE", "Chưa có thông tin nào thay đổi");
  if (a.infoEditsLeft < 1) throw editUsed();
  if (fields.includes("pid")) {
    const other = await openByPid(db, pid);
    if (other && other.id !== a.id) throw pidBusy(pid, other.room.code);
  }
  const now = params.now ?? new Date();
  const code = fields.includes("pid") && isPidCode(a) ? pidVerifyCode(pid) : null;
  const newCode = code && code !== a.verifyCode ? code : null;
  const who = await whoIs(db, params.by);
  try {
    await db.$transaction(async (tx) => {
      const { count } = await tx.admission.updateMany({
        where: { id: a.id, dischargedAt: null, infoEditsLeft: { gt: 0 } },
        data: {
          ...info,
          infoEditsLeft: { decrement: 1 },
          infoEditedAt: now,
          infoEditedById: who.id,
          ...(newCode ? { verifyCode: newCode, codeIssuedAt: now, failedAttempts: 0, lockedUntil: null } : {}),
        },
      });
      if (!count) throw editUsed();
      // Chỉ ghi tên trường: họ tên, PID không được nằm chữ trần trong nhật ký.
      await audit(tx, who, {
        ...at(a),
        action: "CORRECT_PATIENT",
        summary: `Sửa thông tin của ${a.label}: ${fields.map((k) => FIELD_NAME[k]).join(", ")}. Lý do: ${EDIT_REASON[params.reason]}`,
        after: { fields, codeChanged: !!newCode },
      });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw pidBusy(pid, (await openByPid(db, pid))?.room.code ?? "khác");
    }
    throw e;
  }
  return { newCode };
}

/** Quản trị mở thêm đúng một lượt sửa, chỉ khi đã dùng hết. Quyền quản trị kiểm tra ở action. */
export async function grantPatientEdit(db: Db, params: { admissionId: number; reason: string; by?: Actor }): Promise<void> {
  const a = await openAdmission(db, params.admissionId);
  if (!Object.hasOwn(GRANT_REASON, params.reason)) throw new OrderError("REASON_REQUIRED", "Chưa chọn lý do sửa");
  const who = await whoIs(db, params.by);
  await db.$transaction(async (tx) => {
    const { count } = await tx.admission.updateMany({ where: { id: a.id, dischargedAt: null, infoEditsLeft: { lt: 1 } }, data: { infoEditsLeft: 1 } });
    if (!count) throw new OrderError("EDIT_AVAILABLE", "Vẫn còn lượt sửa, chưa cần mở thêm");
    await audit(tx, who, { ...at(a), action: "GRANT_PATIENT_EDIT", summary: `Mở thêm một lượt sửa thông tin cho ${a.label}. Lý do: ${GRANT_REASON[params.reason]}` });
  });
}

function editUsed() {
  return new OrderError("EDIT_USED", "Thông tin người bệnh đã được sửa, hết lượt. Nhờ quản trị mở thêm.");
}

/** PID lưu bản mã nên tìm theo băm tra cứu pid_hash (xem field-crypto.ts). */
function openByPid(db: Db, pid: string) {
  return db.admission.findFirst({ where: { pidHash: blindIndex(pid), dischargedAt: null }, include: { room: true } });
}

function pidBusy(pid: string, roomCode: string) {
  return new OrderError("PATIENT_ADMITTED", `${pid} đang nằm phòng ${roomCode}. Chuyển phòng thay vì nhận mới.`);
}

export type PatientHit = PatientInfo & { roomCode: string | null };

/**
 * Tìm người bệnh đã từng nằm viện theo PID hoặc nhãn, để điền sẵn khi nhận lại.
 * Chưa có API HIS nên chỉ tìm trong dữ liệu của hệ thống này. Mỗi PID trả lượt gần nhất (cả họ tên để điều dưỡng đối chiếu).
 */
export async function searchPatients(db: Db, query: string, limit = 8): Promise<PatientHit[]> {
  const q = query.normalize("NFC").trim().replace(/\s+/g, " ");
  if (q.length < 2) return [];
  // PID lưu bản mã nên không tìm theo tiền tố trong SQL được: lấy lượt gần nhất của mỗi PID, giải mã rồi lọc ở đây.
  // Số người bệnh từng nằm ở các khoa thử chỉ vài nghìn, lọc trong bộ nhớ vẫn nhanh.
  const upper = q.toUpperCase();
  const lower = q.toLowerCase();
  const all = await db.admission.findMany({
    where: { pidHash: { not: null } },
    include: { room: true },
    orderBy: { admittedAt: "desc" },
    distinct: ["pidHash"],
  });
  const rows = all.filter((a) => a.pid!.startsWith(upper) || a.label.toLowerCase().includes(lower)).slice(0, limit);
  return rows.map((a) => ({
    label: a.label,
    pid: a.pid!,
    fullName: a.fullName ?? "",
    gender: a.gender!,
    birthDate: a.birthDate ?? "",
    roomCode: a.dischargedAt ? null : a.room.code,
  }));
}

/** Tuổi tròn năm theo ngày Việt Nam. Ngày sinh dạng "YYYY-MM-DD" (cột birth_date lưu bản mã của chuỗi này). */
export function ageOn(birthDate: Date | string, today = vnToday()): number {
  const b = typeof birthDate === "string" ? birthDate.slice(0, 10) : birthDate.toISOString().slice(0, 10);
  const years = Number(today.slice(0, 4)) - Number(b.slice(0, 4));
  return today.slice(5) < b.slice(5) ? years - 1 : years;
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
  const admission = await db.admission.findUnique({ where: { id: admissionId }, include: { room: { select: { code: true } } } });
  if (!admission) throw new OrderError("ADMISSION_NOT_FOUND", "Không tìm thấy lượt nằm viện");
  if (admission.dischargedAt) throw new OrderError("ADMISSION_CLOSED", "Bệnh nhân đã ra viện");
  return admission;
}

/** Phần chung của dòng nhật ký về một lượt nằm viện. */
function at(a: { id: number; label: string; room: { code: string } }) {
  return { category: "ADMISSION" as const, subject: a.label, roomCode: a.room.code, admissionId: a.id };
}

/** Ghi kiêng khem của người bệnh. Màn hình đặt món sẽ dùng để cảnh báo món không hợp. */
export async function setRestrictions(db: Db, params: { admissionId: number; restrictions: string[]; by?: Actor }) {
  const a = await openAdmission(db, params.admissionId);
  const restrictions = await checkRestrictions(db, params.restrictions);
  const same = JSON.stringify([...a.restrictions].sort()) === JSON.stringify([...restrictions].sort());
  if (same) return { restrictions };
  const who = await whoIs(db, params.by);
  await db.$transaction([
    db.admission.update({ where: { id: params.admissionId }, data: { restrictions } }),
    auditOp(db, who, {
      ...at(a),
      action: "SET_RESTRICTIONS",
      summary: `Đổi kiêng khem của ${a.label}: ${restrictions.length ? restrictions.join(", ") : "không kiêng"}`,
      before: { restrictions: a.restrictions },
      after: { restrictions },
    }),
  ]);
  return { restrictions };
}

/**
 * Chuyển người bệnh sang phòng trống khác. Các phiếu từ hôm nay trở đi đi theo người bệnh
 * (đổi phòng trên phiếu để PVP mang đúng phòng); phiếu các ngày trước giữ phòng cũ.
 */
export async function transferRoom(
  db: Db,
  params: { admissionId: number; toRoomId: number; now?: Date; by?: Actor },
): Promise<{ fromCode: string; toCode: string; movedOrders: number }> {
  const now = params.now ?? new Date();
  const admission = await openAdmission(db, params.admissionId);
  const [from, to] = await Promise.all([
    db.room.findUniqueOrThrow({ where: { id: admission.roomId } }),
    db.room.findUnique({ where: { id: params.toRoomId } }),
  ]);
  if (!to) throw new OrderError("ROOM_NOT_FOUND", "Không tìm thấy phòng");
  if (!to.active) throw new OrderError("ROOM_INACTIVE", `Phòng ${to.code} đang ngừng dùng`);
  if (to.id === from.id) throw new OrderError("ROOM_OCCUPIED", "Người bệnh đang ở phòng này");
  const who = await whoIs(db, params.by);
  try {
    return await db.$transaction(async (tx) => {
      await tx.admission.update({ where: { id: admission.id }, data: { roomId: to.id } });
      const { count } = await tx.mealOrder.updateMany({
        where: { admissionId: admission.id, serviceDate: { gte: toServiceDate(vnToday(now)) } },
        data: { roomId: to.id },
      });
      await audit(tx, who, {
        ...at(admission),
        action: "TRANSFER",
        summary: `Chuyển ${admission.label} từ phòng ${from.code} sang ${to.code} (${count} phiếu đi theo)`,
        roomCode: to.code,
        before: { room: from.code },
        after: { room: to.code, movedOrders: count },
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

/** Cấp mã mới ngẫu nhiên, không theo PID nữa (ví dụ người ngoài biết mã), và mở khóa nếu đang bị khóa vì nhập sai. */
export async function resetVerifyCode(db: Db, params: { admissionId: number; by?: Actor }): Promise<{ verifyCode: string }> {
  const admission = await openAdmission(db, params.admissionId);
  const verifyCode = newVerifyCode([admission.verifyCode, pidVerifyCode(admission.pid)]);
  const who = await whoIs(db, params.by);
  // Không ghi mã vào nhật ký: ai đọc nhật ký cũng không lấy được mã để vào trang đặt món.
  await db.$transaction([
    db.admission.update({
      where: { id: admission.id },
      data: { verifyCode, codeIssuedAt: new Date(), failedAttempts: 0, lockedUntil: null },
    }),
    auditOp(db, who, { ...at(admission), action: "RESET_CODE", summary: `Cấp mã đặt món mới cho ${admission.label}, mã cũ hết hiệu lực` }),
  ]);
  return { verifyCode };
}

/** Mở khóa mã đặt món (người nhà nhập sai nhiều lần) mà không đổi mã. */
export async function unlockVerifyCode(db: Db, params: { admissionId: number; by?: Actor }): Promise<void> {
  const admission = await openAdmission(db, params.admissionId);
  const who = await whoIs(db, params.by);
  await db.$transaction([
    db.admission.update({ where: { id: admission.id }, data: { failedAttempts: 0, lockedUntil: null } }),
    auditOp(db, who, { ...at(admission), action: "UNLOCK_CODE", summary: `Mở khóa mã đặt món của ${admission.label}` }),
  ]);
}

/**
 * Ghi giờ ra viện dự kiến (người bệnh báo sẽ về). Phòng vẫn mở tới khi điều dưỡng xác nhận ra viện.
 * Truyền null để bỏ giờ đã ghi.
 */
export async function setPlannedDischarge(db: Db, params: { admissionId: number; at: Date | null; by?: Actor }): Promise<void> {
  const admission = await openAdmission(db, params.admissionId);
  const who = await whoIs(db, params.by);
  await db.$transaction([
    db.admission.update({ where: { id: admission.id }, data: { plannedDischargeAt: params.at } }),
    auditOp(db, who, {
      ...at(admission),
      action: "PLAN_DISCHARGE",
      summary: params.at ? `Ghi giờ ra viện dự kiến của ${admission.label}` : `Bỏ giờ ra viện dự kiến của ${admission.label}`,
      before: { plannedDischargeAt: admission.plannedDischargeAt?.toISOString() ?? null },
      after: { plannedDischargeAt: params.at?.toISOString() ?? null },
    }),
  ]);
}

/**
 * Danh sách phòng theo khoa, kèm lượt nằm viện đang mở (nếu có) và lượt đã ra viện
 * nhưng còn phiếu từ hôm nay trở đi (để điều dưỡng hủy khi người bệnh nhắc).
 */
/**
 * Phòng của khoa cho màn Điều dưỡng. Có `next` (bữa sắp chốt) thì đánh dấu người bệnh chưa có phiếu bữa đó:
 * bếp không nấu suất mặc định, nên điều dưỡng cần thấy để đi hỏi.
 */
export async function wardRooms(db: Db, params: { departmentId?: number; now?: Date; next?: { serviceDate: string; meal: Meal; label: string } | null }) {
  const now = params.now ?? new Date();
  const fromToday = { status: "OPEN" as const, serviceDate: { gte: toServiceDate(vnToday(now)) } };
  const rooms = await db.room.findMany({
    // Phòng ngừng dùng không còn trong danh sách nhận bệnh nhân.
    where: { active: true, ...(params.departmentId ? { departmentId: params.departmentId } : {}) },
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
  const next = params.next;
  const ordered = next
    ? new Set(
        (
          await db.mealOrder.findMany({
            where: { status: "OPEN", serviceDate: toServiceDate(next.serviceDate), meal: next.meal, admission: { dischargedAt: null, room: params.departmentId ? { departmentId: params.departmentId } : undefined } },
            select: { admissionId: true },
          })
        ).map((o) => o.admissionId),
      )
    : null;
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
            fullName: a.fullName,
            pid: a.pid,
            gender: a.gender,
            birthDate: a.birthDate,
            dietCode: a.dietCode,
            dietName: a.diet.name,
            verifyCode: a.verifyCode,
            admittedAt: a.admittedAt,
            codeIssuedAt: a.codeIssuedAt,
            infoEditsLeft: a.infoEditsLeft,
            infoEditedAt: a.infoEditedAt,
            infoEditedById: a.infoEditedById,
            plannedDischargeAt: a.plannedDischargeAt,
            lockedUntil: a.lockedUntil && a.lockedUntil > now ? a.lockedUntil : null,
            locked: !!a.lockedUntil && a.lockedUntil > now,
            restrictions: a.restrictions,
            upcomingOrders: a._count.orders,
            needsReview: a.orders.length,
            /** Nhãn bữa sắp chốt mà người bệnh chưa có phiếu, ví dụ "tối 16/11"; null là đã đặt hoặc không xét. */
            unorderedNext: ordered && next && !ordered.has(a.id) ? next.label.toLowerCase() : null,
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
