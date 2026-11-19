import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  listFeedback,
  newBugCount,
  reportBug,
  setFeedbackStatus,
  snoozeSurvey,
  submitSurvey,
  surveyDue,
  surveySummary,
  type Who,
} from "@/server/app-feedback";
import { db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
let nurse: Who;
let admin: Who;
let family: Who;
const T0 = new Date("2026-12-01T02:00:00Z");
const days = (n: number) => new Date(T0.getTime() + n * 24 * 3600 * 1000);

beforeEach(async () => {
  fx = await seedFixture();
  const n = await db.staffUser.create({ data: { username: "dd01", displayName: "ĐD 01", role: "NURSE", passwordHash: "x" } });
  const a = await db.staffUser.create({ data: { username: "qt01", displayName: "QT 01", role: "ADMIN", passwordHash: "x" } });
  nurse = { kind: "staff", staffUserId: n.id, role: "NURSE" };
  admin = { kind: "staff", staffUserId: a.id, role: "ADMIN" };
  family = { kind: "patient", admissionId: fx.admissions.a.id, roomCode: "501" };
});
afterAll(async () => {
  await db.$disconnect();
});

describe("báo lỗi", () => {
  it("cần chọn loại sự cố; chọn Khác thì phải mô tả", async () => {
    await expectCode(reportBug(db, nurse, { choice: "" }), "INVALID_FEEDBACK");
    await expectCode(reportBug(db, nurse, { choice: "KHAC", comment: "  " }), "INVALID_FEEDBACK");
    await expectCode(reportBug(db, nurse, { choice: "CHAM", comment: "x".repeat(501) }), "INVALID_FEEDBACK");
    const r = await reportBug(db, family, { choice: "KHONG_LUU", comment: " bấm Lưu   không được ", page: "/phong/abc123", device: "iPhone" });
    expect([r.role, r.roomCode, r.comment, r.status, r.page]).toEqual(["PATIENT", "501", "bấm Lưu không được", "NEW", "/phong/…"]);
  });

  it("quản trị thấy, đổi trạng thái; số chưa xem giảm", async () => {
    await reportBug(db, nurse, { choice: "CHAM" });
    await reportBug(db, admin, { choice: "SAI_THONG_TIN", comment: "Sai giờ chốt" });
    expect(await newBugCount(db)).toBe(2);
    const rows = await listFeedback(db, { kind: "BUG" });
    expect(rows.map((r) => [r.role, r.choiceLabel])).toEqual([
      ["ADMIN", "Hiện sai thông tin"],
      ["NURSE", "Chậm, treo, trắng màn"],
    ]);
    expect(rows[1].who).toBe("ĐD 01 (dd01)");
    await setFeedbackStatus(db, { id: rows[0].id, status: "DONE" });
    expect(await newBugCount(db)).toBe(1);
    expect((await listFeedback(db, { kind: "BUG", status: "NEW" })).map((r) => r.role)).toEqual(["NURSE"]);
  });
});

describe("khảo sát", () => {
  it("nhân viên: lần đầu chỉ hẹn 2 ngày sau; trả lời xong 14 ngày sau mới hỏi lại; Để sau thì 3 ngày", async () => {
    expect(await surveyDue(db, nurse, T0)).toBe(false);
    expect(await surveyDue(db, nurse, days(1))).toBe(false);
    expect(await surveyDue(db, nurse, days(2))).toBe(true);
    await snoozeSurvey(db, nurse, days(2));
    expect(await surveyDue(db, nurse, days(4))).toBe(false);
    expect(await surveyDue(db, nurse, days(5))).toBe(true);
    await submitSurvey(db, nurse, { stars: 4, choice: "NHAN_BN", comment: "Nhanh hơn giấy" }, days(5));
    expect(await surveyDue(db, nurse, days(18))).toBe(false);
    expect(await surveyDue(db, nurse, days(19))).toBe(true);
  });

  it("không hỏi quản trị; kiểm tra số sao và lựa chọn theo vị trí", async () => {
    expect(await surveyDue(db, admin, days(30))).toBe(false);
    await expectCode(submitSurvey(db, admin, { stars: 5 }), "INVALID_FEEDBACK");
    await expectCode(submitSurvey(db, nurse, { stars: 0 }), "INVALID_FEEDBACK");
    await expectCode(submitSurvey(db, nurse, { stars: 3, choice: "DI_BUONG" }), "INVALID_FEEDBACK");
    const r = await submitSurvey(db, nurse, { stars: 3, choice: "", comment: "" });
    expect([r.choice, r.comment]).toEqual([null, null]);
  });

  it("người nhà: mời sau 1 ngày nằm viện khi đã có phiếu; trả lời xong không hỏi lại", async () => {
    const admittedAt = T0;
    await db.admission.update({ where: { id: fx.admissions.a.id }, data: { admittedAt } });
    expect(await surveyDue(db, family, days(2))).toBe(false); // chưa có phiếu nào
    await db.mealOrder.create({ data: { admissionId: fx.admissions.a.id, roomId: fx.rooms.room501.id, serviceDate: new Date("2026-12-01"), meal: "TRUA" } });
    expect(await surveyDue(db, family, days(0.5))).toBe(false);
    expect(await surveyDue(db, family, days(1))).toBe(true);
    await snoozeSurvey(db, family, days(1));
    expect(await surveyDue(db, family, days(1.5))).toBe(false);
    expect(await surveyDue(db, family, days(2))).toBe(true);
    await submitSurvey(db, family, { stars: 5, choice: "CHU_TO" }, days(2));
    expect(await surveyDue(db, family, days(60))).toBe(false);
  });

  it("tóm tắt theo vị trí: số lượt, sao trung bình, đếm lựa chọn", async () => {
    await submitSurvey(db, nurse, { stars: 4, choice: "MA_QR" });
    await submitSurvey(db, nurse, { stars: 5, choice: "MA_QR" });
    await submitSurvey(db, family, { stars: 2, choice: "DE_DAT" });
    const s = await surveySummary(db);
    const n = s.find((x) => x.role === "NURSE")!;
    expect([n.count, n.avgStars, n.stars]).toEqual([2, 4.5, [0, 0, 0, 1, 1]]);
    expect(n.choices.find((c) => c.label === "Cấp mã, in QR")?.count).toBe(2);
    expect(s.find((x) => x.role === "PATIENT")?.avgStars).toBe(2);
    expect(s.find((x) => x.role === "KITCHEN")?.avgStars).toBeNull();
  });
});
