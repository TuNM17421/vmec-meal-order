import { describe, expect, it } from "vitest";
import { legacyRedirect } from "@/server/legacy-urls";

describe("legacyRedirect: đường dẫn tiếng Việt cũ sang tiếng Anh", () => {
  it("QR dán phòng và trang người nhà", () => {
    expect(legacyRedirect("/phong/abc123", "")).toBe("/rooms/abc123");
    expect(legacyRedirect("/phong/abc123/chon", "?ngay=2026-12-01&bua=TRUA")).toBe("/rooms/abc123/order?date=2026-12-01&meal=TRUA");
    expect(legacyRedirect("/phong/abc123/da-luu", "?ngay=2026-12-01&bua=TOI")).toBe("/rooms/abc123/order/confirmation?date=2026-12-01&meal=TOI");
    expect(legacyRedirect("/phong/abc123/gop-y", "?loai=loi")).toBe("/rooms/abc123/feedback?type=bug");
    expect(legacyRedirect("/phong/abc123/thuc-don", "?xem=khach")).toBe("/rooms/abc123/menu?view=guest");
    expect(legacyRedirect("/phong/abc123/danh-gia", "?phieu=9&xong=1")).toBe("/rooms/abc123/ratings?orderId=9&done=1");
  });

  it("màn nhân viên, giữ tiền tố ngôn ngữ", () => {
    expect(legacyRedirect("/dang-nhap", "")).toBe("/login");
    expect(legacyRedirect("/en/bep/dieu-phoi", "?ngay=2026-12-01&bua=SANG&tab=chua-dat")).toBe("/en/kitchen/board?date=2026-12-01&meal=SANG&tab=unordered");
    expect(legacyRedirect("/bep/dieu-phoi/in", "?loai=khach")).toBe("/kitchen/board/print?type=guests");
    expect(legacyRedirect("/bep/thuc-don", "?tuan=2026-11-30&loai=o-cu")).toBe("/kitchen/menus?week=2026-11-30&track=postpartum");
    expect(legacyRedirect("/dieu-duong", "?khoa=2&phong=5&man=huy")).toBe("/nurse?departmentId=2&room=5&screen=discharge");
    expect(legacyRedirect("/pvp/di-buong", "?khoa=1")).toBe("/room-service/rounds?departmentId=1");
    expect(legacyRedirect("/quan-tri/tai-khoan", "?loc=tam-khoa&vai=NURSE")).toBe("/admin/accounts?filter=locked&role=NURSE");
    expect(legacyRedirect("/quan-tri/nhat-ky", "?tu=2026-11-01&den=2026-11-07&loai=ORDER")).toBe("/admin/activity-logs?from=2026-11-01&to=2026-11-07&category=ORDER");
    expect(legacyRedirect("/anh-mon/7", "?w=160&v=2")).toBe("/api/v1/dish-photos/7?width=160&v=2");
  });

  it("trang chủ chỉ đổi khi còn query cũ; đường dẫn mới không đổi", () => {
    expect(legacyRedirect("/", "?khoa=3")).toBe("/?departmentId=3");
    expect(legacyRedirect("/vi", "?khoa=3")).toBe("/vi?departmentId=3");
    expect(legacyRedirect("/", "")).toBeNull();
    expect(legacyRedirect("/", "?departmentId=3")).toBeNull();
    expect(legacyRedirect("/rooms/abc123", "")).toBeNull();
    expect(legacyRedirect("/kitchen/board", "?date=2026-12-01")).toBeNull();
    expect(legacyRedirect("/bepx", "")).toBeNull();
  });
});
