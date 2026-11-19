import { StaffFrame } from "@/app/[lang]/_components/side-nav";

/**
 * Một khung chung cho mọi màn nhân viên (Trang chủ, Điều dưỡng, Phục vụ phòng, Bếp, Quản trị, Đổi mật khẩu).
 * Chuyển giữa các khu vẫn giữ nguyên thanh trái, không dựng lại (trước đây mỗi khu một layout nên thanh trái
 * hiện khung chờ rồi mới vẽ lại, trông như nháy).
 */
export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return <StaffFrame>{children}</StaffFrame>;
}
