import "server-only";
import { headers } from "next/headers";
import QRCode from "qrcode";

/**
 * Địa chỉ gốc in vào mã QR dán phòng. Đặt PUBLIC_BASE_URL khi có tên miền cố định (named tunnel);
 * chưa đặt thì lấy theo địa chỉ đang mở trang (ví dụ quick tunnel lúc thử).
 */
export async function publicOrigin(): Promise<string> {
  const fixed = process.env.PUBLIC_BASE_URL?.replace(/\/+$/, "");
  if (fixed) return fixed;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function roomUrl(qrToken: string): Promise<string> {
  return `${await publicOrigin()}/phong/${qrToken}`;
}

/** Mã QR dạng SVG (vẽ ngay trên máy chủ, không gọi dịch vụ ngoài). */
export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#1C2A38", light: "#FFFFFF" } });
}
