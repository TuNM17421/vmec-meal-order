import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { changeOwnPassword, createSession, findSession, authenticate } from "@/server/auth";
import { createStaff } from "@/server/admin";
import { departmentOptions, wardDashboard } from "@/server/dashboard";
import { tr } from "@/i18n/server-text";
import { saveTray } from "@/server/feedback";
import { activeNav } from "@/server/nav-model";
import { navBadges, navGroups } from "@/server/nav";
import { saveOrder } from "@/server/orders";
import { BEFORE_ALL_CUTOFFS, DAY, db, expectCode, seedFixture } from "./helpers";

type Fx = Awaited<ReturnType<typeof seedFixture>>;
let fx: Fx;
/** 12:00 giờ VN ngày 1/12: đã phát sáng và trưa. */
const noon = new Date("2026-12-01T05:00:00Z");

beforeEach(async () => {
  fx = await seedFixture();
});
afterAll(async () => {
  await db.$disconnect();
});

describe("thanh điều hướng trái (NV-04)", () => {
  it("chỉ hiện nhóm mà vai trò được dùng, trang chủ đứng đầu", () => {
    const keys = (role: Parameters<typeof navGroups>[0]) => navGroups(role).map((g) => [g.label, g.items.map((i) => i.key)]);
    expect(keys("NURSE")).toEqual([
      [null, ["home"]],
      ["Khoa", ["rooms"]],
    ]);
    expect(keys("KITCHEN").map((g) => g[0])).toEqual([null, "Bếp"]);
    expect(keys("PVP")).toEqual([
      [null, ["home"]],
      ["Khoa", ["ward", "rounds", "deliver", "trays"]],
    ]);
    // Quản trị: nhóm Quản trị ngay dưới Trang chủ, Khoa và Bếp gập lại.
    expect(navGroups("ADMIN").map((g) => [g.label, !!g.fold])).toEqual([
      [null, false],
      ["Quản trị", false],
      ["Khoa", true],
      ["Bếp", true],
    ]);
  });

  it("mục đang mở là mục khớp đường dẫn dài nhất", () => {
    const g = navGroups("ADMIN");
    expect(activeNav(g, "/")).toBe("home");
    expect(activeNav(g, "/kitchen/menus")).toBe("menu");
    expect(activeNav(g, "/kitchen/menus/publish")).toBe("publish");
    expect(activeNav(g, "/kitchen/board/print")).toBe("board");
    expect(activeNav(g, "/room-service")).toBe("ward");
    expect(activeNav(g, "/room-service/tray-returns")).toBe("trays");
    expect(activeNav(g, "/room-service/deliveries")).toBe("deliver");
    expect(activeNav(g, "/kitchen/tray-returns")).toBe("feedback");
    expect(activeNav(g, "/account/password")).toBeNull();
  });

  it("đếm phòng chưa có phiếu bữa sắp chốt và khay chưa thu, số 0 thì không hiện", async () => {
    const { a, b } = fx.admissions;
    // 17:00 ngày 30/11: bữa sắp chốt là sáng 1/12, cả 2 phòng chưa đặt.
    expect(await navBadges(db, { role: "PVP", now: BEFORE_ALL_CUTOFFS })).toEqual({ rounds: 2 });
    const order = (admissionId: number, meal: "SANG" | "TRUA") =>
      saveOrder(db, { admissionId, serviceDate: DAY, meal, expectedVersion: null, patient: { dishId: meal === "SANG" ? fx.dishes.chao.id : fx.dishes.com.id }, actor: { channel: "QR" }, now: BEFORE_ALL_CUTOFFS });
    await order(a.id, "SANG");
    await order(a.id, "TRUA");
    await order(b.id, "TRUA");
    expect((await navBadges(db, { role: "PVP", now: BEFORE_ALL_CUTOFFS })).rounds).toBe(1);

    // Trưa 1/12: 2 khay bữa trưa chưa thu. Điều dưỡng không thấy số của PVP,
    // nhưng thấy 2 phòng chưa đặt bữa chiều trong "Cần xử lý" (bếp không nấu suất mặc định).
    // Chỉ khay đã giao mới cần thu.
    expect((await navBadges(db, { role: "PVP", now: noon })).trays).toBeUndefined();
    await db.mealOrder.updateMany({ where: { meal: "TRUA" }, data: { deliveryStatus: "DELIVERED", deliveredAt: noon } });
    const atNoon = await navBadges(db, { role: "PVP", now: noon });
    expect(atNoon.trays).toBe(2);
    expect(await navBadges(db, { role: "NURSE", now: noon })).toEqual({ rooms: 2 });
    const d = await wardDashboard(db, { departmentId: (await db.room.findUniqueOrThrow({ where: { id: a.roomId } })).departmentId, now: noon });
    expect(d.todo.map((t) => t.pill)).toEqual(["Chưa đặt", "Chưa đặt"]);
    // Có họ tên thì hiện họ tên, lượt cũ chưa có thì hiện nhãn; bản tiếng Anh vẫn dịch được.
    await db.admission.update({ where: { id: a.id }, data: { fullName: "Trần Thị Mẫu" } });
    const named = await wardDashboard(db, { departmentId: (await db.room.findUniqueOrThrow({ where: { id: a.roomId } })).departmentId, now: noon });
    expect(named.todo.map((t) => t.text.split(":")[0])).toEqual(["Trần Thị Mẫu", "Bệnh nhân B"]);
    expect(tr("en", named.todo[0].text)).toMatch(/^Trần Thị Mẫu: no dinner .*order yet, cutoff/);
    const trua = await db.mealOrder.findMany({ where: { meal: "TRUA" } });
    for (const o of trua) await saveTray(db, { orderId: o.id, level: "ALL", now: noon });
    expect((await navBadges(db, { role: "PVP", now: noon })).trays).toBeUndefined();
  });
});

describe("ô chọn khoa", () => {
  it("mỗi khoa kèm tầng, số phòng và số phòng chưa đặt bữa sắp chốt", async () => {
    const { a } = fx.admissions;
    const dept = (await db.room.findUniqueOrThrow({ where: { id: a.roomId } })).departmentId;
    const before = await departmentOptions(db, BEFORE_ALL_CUTOFFS);
    const mine = before.options.find((o) => o.id === dept)!;
    expect(mine.unordered).toBe(2);
    expect(mine.rooms).toBe(await db.room.count({ where: { departmentId: dept, active: true } }));
    expect(before.hint).toMatch(/^phòng chưa đặt bữa sáng /);
    await saveOrder(db, { admissionId: a.id, serviceDate: DAY, meal: "SANG", expectedVersion: null, patient: { dishId: fx.dishes.chao.id }, actor: { channel: "QR" }, now: BEFORE_ALL_CUTOFFS });
    expect((await departmentOptions(db, BEFORE_ALL_CUTOFFS)).options.find((o) => o.id === dept)!.unordered).toBe(1);
  });
});

describe("tự đổi mật khẩu", () => {
  it("phải đúng mật khẩu cũ, đổi xong đăng xuất máy khác nhưng giữ máy đang dùng", async () => {
    const { staff, password } = await createStaff(db, { username: "dd09", displayName: "ĐD 09", role: "NURSE" });
    const here = await createSession(db, { staffId: staff.id });
    const other = await createSession(db, { staffId: staff.id });
    await expectCode(changeOwnPassword(db, { staffId: staff.id, current: "sai-mat-khau", next: "mat-khau-moi-1" }), "WRONG_PASSWORD");
    await expectCode(changeOwnPassword(db, { staffId: staff.id, current: password, next: "ngan" }), "PASSWORD_INVALID");
    await expectCode(changeOwnPassword(db, { staffId: staff.id, current: password, next: password }), "PASSWORD_INVALID");

    await changeOwnPassword(db, { staffId: staff.id, current: password, next: "mat-khau-moi-1", keepToken: here.token });
    expect(await findSession(db, { token: here.token })).toBeTruthy();
    expect(await findSession(db, { token: other.token })).toBeNull();
    await expectCode(authenticate(db, { username: "dd09", password }), "LOGIN_FAILED");
    await expect(authenticate(db, { username: "dd09", password: "mat-khau-moi-1" })).resolves.toMatchObject({ role: "NURSE" });
  });
});
