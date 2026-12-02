// Báo lỗi và khảo sát trải nghiệm app trong đợt chạy thử ở khoa.
// - Báo lỗi: ai cũng gửi được bất cứ lúc nào (menu tài khoản của nhân viên, cuối trang người nhà).
// - Khảo sát: thỉnh thoảng mời góp ý. Một thẻ nhỏ không chặn việc đang làm, bấm mới mở form.
//   Form chỉ có số sao, 1 câu chọn theo vị trí và 1 ô viết không bắt buộc.
// - Quản trị xem ở Quản trị › Phản hồi app. Không lưu tên người bệnh; người nhà chỉ gắn lượt nằm viện và mã phòng.

import type { FeedbackKind, FeedbackStatus, PrismaClient, StaffRole } from "@prisma/client";
import { OrderError } from "./errors";

type Db = PrismaClient;

export type FeedbackRole = StaffRole | "PATIENT";
export type Option = { code: string; label: string };

export const FEEDBACK_ROLE_LABEL: Record<FeedbackRole, string> = {
  KITCHEN: "Bếp",
  PVP: "Phục vụ phòng",
  NURSE: "Điều dưỡng",
  ADMIN: "Quản trị",
  PATIENT: "Người bệnh, người nhà",
};

export const COMMENT_MAX = 500;
const DAY = 24 * 3600 * 1000;
/** Nhân viên: lần mời đầu sau 2 ngày dùng, trả lời xong thì 14 ngày sau mới hỏi lại, bấm "Để sau" thì 3 ngày. */
export const STAFF_FIRST_DAYS = 2;
export const STAFF_EVERY_DAYS = 14;
export const STAFF_SNOOZE_DAYS = 3;
/** Người nhà: mời sau 1 ngày nằm viện và đã có ít nhất 1 phiếu; trả lời xong không hỏi lại trong lượt đó. "Để sau" thì 1 ngày. */
export const PATIENT_FIRST_DAYS = 1;
export const PATIENT_SNOOZE_DAYS = 1;

export const STAR_TEXT = ["", "Rất khó dùng", "Khó dùng", "Tạm được", "Dễ dùng", "Rất dễ dùng"];

/** Loại sự cố: chọn một, để quản trị gom nhóm. */
export const BUG_TYPES: Option[] = [
  { code: "KHONG_LUU", label: "Bấm lưu, gửi không được" },
  { code: "SAI_THONG_TIN", label: "Hiện sai thông tin" },
  { code: "CHAM", label: "Chậm, treo, trắng màn" },
  { code: "KHO_HIEU", label: "Không biết bấm vào đâu" },
  { code: "KHAC", label: "Khác" },
];

export type Survey = { question: string; options: Option[]; textLabel: string; placeholder: string };

/** Câu hỏi khảo sát theo vị trí. Quản trị không bị hỏi (là người đọc kết quả). */
export const SURVEYS: Record<Exclude<FeedbackRole, "ADMIN">, Survey> = {
  KITCHEN: {
    question: "Việc nào trên app còn mất thời gian nhất?",
    options: [
      { code: "DIEU_PHOI", label: "Xem bảng điều phối" },
      { code: "THUC_DON", label: "Nhập, đăng thực đơn" },
      { code: "MON", label: "Quản lý danh mục món" },
      { code: "PHAN_HOI", label: "Xem thu khay, phản hồi" },
      { code: "KHONG", label: "Không có, đều ổn" },
    ],
    textLabel: "Muốn app làm thêm hoặc sửa gì?",
    placeholder: "Ví dụ: in phiếu cho từng xe đẩy",
  },
  NURSE: {
    question: "Việc nào trên app còn mất thời gian nhất?",
    options: [
      { code: "NHAN_BN", label: "Nhận bệnh nhân" },
      { code: "DAT_GIUP", label: "Đặt, sửa món giúp" },
      { code: "MA_QR", label: "Cấp mã, in QR" },
      { code: "THEO_DOI", label: "Theo dõi phòng chưa đặt" },
      { code: "KHONG", label: "Không có, đều ổn" },
    ],
    textLabel: "Muốn app làm thêm hoặc sửa gì?",
    placeholder: "Ví dụ: nhắc khi phòng chưa đặt bữa trưa",
  },
  PVP: {
    question: "Việc nào trên app còn mất thời gian nhất?",
    options: [
      { code: "DI_BUONG", label: "Lấy yêu cầu đặt món" },
      { code: "THU_KHAY", label: "Thu khay" },
      { code: "TONG_QUAN", label: "Xem tổng quan khoa" },
      { code: "KHONG", label: "Không có, đều ổn" },
    ],
    textLabel: "Muốn app làm thêm hoặc sửa gì?",
    placeholder: "Ví dụ: lọc phòng theo tầng",
  },
  PATIENT: {
    question: "Điều gì nên làm tốt hơn?",
    options: [
      { code: "CHU_TO", label: "Chữ to, dễ đọc hơn" },
      { code: "ANH_MON", label: "Ảnh món rõ hơn" },
      { code: "DE_DAT", label: "Các bước đặt món đơn giản hơn" },
      { code: "THEM_MON", label: "Thêm món để chọn" },
      { code: "KHONG", label: "Không có, đều ổn" },
    ],
    textLabel: "Góp ý thêm",
    placeholder: "Ví dụ: muốn biết món nào hợp người tiểu đường",
  },
};

export function surveyFor(role: FeedbackRole): Survey | null {
  return role === "ADMIN" ? null : SURVEYS[role];
}

export type Who =
  | { kind: "staff"; staffUserId: number; role: StaffRole }
  | { kind: "patient"; admissionId: number; roomCode: string };

const roleOf = (who: Who): FeedbackRole => (who.kind === "staff" ? who.role : "PATIENT");
const owner = (who: Who) => (who.kind === "staff" ? { staffUserId: who.staffUserId } : { admissionId: who.admissionId, roomCode: who.roomCode });
const bad = (field: string, message: string) => new OrderError("INVALID_FEEDBACK", message, { field });

function cleanComment(raw: string | null | undefined): string | null {
  const t = (raw ?? "").normalize("NFC").trim().replace(/[ \t]+/g, " ");
  if (t.length > COMMENT_MAX) throw bad("comment", `Tối đa ${COMMENT_MAX} ký tự`);
  return t || null;
}
const clip = (s: string | null | undefined, n: number) => (s ? s.slice(0, n) : null);
/** Đường dẫn trang người nhà chứa mã QR của phòng: bỏ đi, chỉ giữ phần sau (đã có mã phòng riêng). */
const cleanPage = (p: string | null | undefined) => clip(p?.replace(/^\/rooms\/[^/?#]+/, "/rooms/…"), 200);

export async function reportBug(
  db: Db,
  who: Who,
  input: { choice: string; comment?: string | null; page?: string | null; device?: string | null },
) {
  if (!BUG_TYPES.some((t) => t.code === input.choice)) throw bad("choice", "Chọn loại sự cố");
  const comment = cleanComment(input.comment);
  if (input.choice === "KHAC" && !comment) throw bad("comment", "Ghi vài chữ chuyện gì xảy ra");
  return db.appFeedback.create({
    data: { kind: "BUG", role: roleOf(who), ...owner(who), choice: input.choice, comment, page: cleanPage(input.page), device: clip(input.device, 300) },
  });
}

export async function submitSurvey(
  db: Db,
  who: Who,
  input: { stars: number; choice?: string | null; comment?: string | null; page?: string | null; device?: string | null },
  now = new Date(),
) {
  const survey = surveyFor(roleOf(who));
  if (!survey) throw bad("stars", "Tài khoản quản trị không cần trả lời khảo sát");
  if (!Number.isInteger(input.stars) || input.stars < 1 || input.stars > 5) throw bad("stars", "Chọn số sao");
  const choice = input.choice || null;
  if (choice && !survey.options.some((o) => o.code === choice)) throw bad("choice", "Lựa chọn không hợp lệ");
  const comment = cleanComment(input.comment);
  const row = await db.appFeedback.create({
    data: { kind: "SURVEY", role: roleOf(who), ...owner(who), stars: input.stars, choice, comment, page: cleanPage(input.page), device: clip(input.device, 300) },
  });
  await setNext(db, who, who.kind === "staff" ? new Date(now.getTime() + STAFF_EVERY_DAYS * DAY) : FAR_FUTURE);
  return row;
}

/** "Để sau": hẹn lại vài ngày. */
export async function snoozeSurvey(db: Db, who: Who, now = new Date()) {
  const days = who.kind === "staff" ? STAFF_SNOOZE_DAYS : PATIENT_SNOOZE_DAYS;
  await setNext(db, who, new Date(now.getTime() + days * DAY));
}

/** Người nhà đã trả lời thì không hỏi lại trong lượt nằm viện này. */
const FAR_FUTURE = new Date("9999-12-31T00:00:00Z");

async function setNext(db: Db, who: Who, at: Date) {
  if (who.kind === "staff") await db.staffUser.update({ where: { id: who.staffUserId }, data: { surveyNextAt: at } });
  else await db.admission.update({ where: { id: who.admissionId }, data: { surveyNextAt: at } });
}

/**
 * Có nên hiện thẻ mời góp ý không.
 * Nhân viên chưa có lịch: hẹn STAFF_FIRST_DAYS ngày sau (lần này không hỏi).
 * Người nhà: sau PATIENT_FIRST_DAYS ngày nằm viện và đã có ít nhất một phiếu.
 */
export async function surveyDue(db: Db, who: Who, now = new Date()): Promise<boolean> {
  if (who.kind === "staff") {
    if (who.role === "ADMIN") return false;
    const u = await db.staffUser.findUnique({ where: { id: who.staffUserId }, select: { surveyNextAt: true } });
    if (!u) return false;
    if (!u.surveyNextAt) {
      await setNext(db, who, new Date(now.getTime() + STAFF_FIRST_DAYS * DAY));
      return false;
    }
    return u.surveyNextAt <= now;
  }
  const a = await db.admission.findUnique({
    where: { id: who.admissionId },
    select: { surveyNextAt: true, admittedAt: true, dischargedAt: true, _count: { select: { orders: true } } },
  });
  if (!a || a.dischargedAt || a._count.orders === 0) return false;
  const at = a.surveyNextAt ?? new Date(a.admittedAt.getTime() + PATIENT_FIRST_DAYS * DAY);
  return at <= now;
}

// ---------- Quản trị ----------

export type FeedbackRow = {
  id: number;
  kind: FeedbackKind;
  role: FeedbackRole;
  who: string;
  stars: number | null;
  choice: string | null;
  choiceLabel: string | null;
  comment: string | null;
  page: string | null;
  device: string | null;
  status: FeedbackStatus;
  createdAt: Date;
};

function choiceLabel(kind: FeedbackKind, role: string, code: string | null): string | null {
  if (!code) return null;
  const list = kind === "BUG" ? BUG_TYPES : (surveyFor(role as FeedbackRole)?.options ?? []);
  return list.find((o) => o.code === code)?.label ?? code;
}

export async function listFeedback(
  db: Db,
  params: { kind: FeedbackKind; role?: FeedbackRole | null; status?: FeedbackStatus | null; take?: number },
): Promise<FeedbackRow[]> {
  const rows = await db.appFeedback.findMany({
    where: { kind: params.kind, ...(params.role ? { role: params.role } : {}), ...(params.status ? { status: params.status } : {}) },
    orderBy: { createdAt: "desc" },
    take: params.take ?? 200,
    include: { staffUser: { select: { displayName: true, username: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    role: r.role as FeedbackRole,
    who: r.staffUser ? `${r.staffUser.displayName} (${r.staffUser.username})` : r.roomCode ? `Phòng ${r.roomCode}` : FEEDBACK_ROLE_LABEL[r.role as FeedbackRole] ?? r.role,
    stars: r.stars,
    choice: r.choice,
    choiceLabel: choiceLabel(r.kind, r.role, r.choice),
    comment: r.comment,
    page: r.page,
    device: r.device,
    status: r.status,
    createdAt: r.createdAt,
  }));
}

export type RoleSummary = { role: FeedbackRole; count: number; avgStars: number | null; stars: number[]; choices: { label: string; count: number }[] };

/** Tóm tắt khảo sát theo vị trí: số lượt, sao trung bình, phân bố sao, đếm từng lựa chọn. */
export async function surveySummary(db: Db, params: { since?: Date } = {}): Promise<RoleSummary[]> {
  const rows = await db.appFeedback.findMany({
    where: { kind: "SURVEY", ...(params.since ? { createdAt: { gte: params.since } } : {}) },
    select: { role: true, stars: true, choice: true },
  });
  return (Object.keys(SURVEYS) as (keyof typeof SURVEYS)[]).map((role) => {
    const mine = rows.filter((r) => r.role === role);
    const stars = [1, 2, 3, 4, 5].map((s) => mine.filter((r) => r.stars === s).length);
    const total = mine.reduce((s, r) => s + (r.stars ?? 0), 0);
    return {
      role,
      count: mine.length,
      avgStars: mine.length ? Math.round((total / mine.length) * 10) / 10 : null,
      stars,
      choices: SURVEYS[role].options.map((o) => ({ label: o.label, count: mine.filter((r) => r.choice === o.code).length })),
    };
  });
}

export async function setFeedbackStatus(db: Db, params: { id: number; status: FeedbackStatus }) {
  await db.appFeedback.update({ where: { id: params.id }, data: { status: params.status } });
}

/** Số báo lỗi chưa xem (số trên mục "Phản hồi app"). */
export function newBugCount(db: Db): Promise<number> {
  return db.appFeedback.count({ where: { kind: "BUG", status: "NEW" } });
}
