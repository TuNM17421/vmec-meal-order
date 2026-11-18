// Ký xác nhận suất khách (BN-03c). Chỉ khi người bệnh, người nhà tự đặt qua QR và phiếu có suất khách mới;
// PVP, điều dưỡng đặt giúp thì không ký. Nét ký lưu dạng chuỗi lệnh vẽ "M x,y L x,y…" (khung 350×132),
// máy chủ tự dựng SVG khi xem nên không nhận markup từ trình duyệt.

import type { PrismaClient } from "@prisma/client";
import { OrderError } from "./errors";

type Db = PrismaClient;

export const SIGNATURE_W = 350;
export const SIGNATURE_H = 132;
/** Giới hạn độ dài nét ký (byte), khoảng 50KB. */
export const SIGNATURE_MAX = 50_000;
/** Giữ ảnh ký bao nhiêu ngày; quá hạn thì xóa nét ký, giữ dòng nhật ký. */
export const SIGNATURE_KEEP_DAYS = 90;
export const SIGNERS = ["PATIENT", "FAMILY"] as const;
export type Signer = (typeof SIGNERS)[number];
export type Signature = { signer: Signer; path: string };

const POINT = String.raw`\d{1,3}(?:\.\d)?,\d{1,3}(?:\.\d)?`;
const PATH_RE = new RegExp(String.raw`^(?:M${POINT}(?: L${POINT})*)(?: M${POINT}(?: L${POINT})*)*$`);

/** Kiểm tra nét ký: đúng dạng, đủ dài để là một chữ ký, không quá 50KB. */
export function checkSignature(sig: Signature | null | undefined): Signature {
  if (!sig || !SIGNERS.includes(sig.signer)) throw new OrderError("SIGNATURE_REQUIRED", "Ký xác nhận suất khách trước khi đặt");
  const path = sig.path.trim();
  if (path.length > SIGNATURE_MAX || !PATH_RE.test(path) || (path.match(/L/g)?.length ?? 0) < 3) {
    throw new OrderError("SIGNATURE_REQUIRED", "Chữ ký chưa rõ, ký lại trong khung");
  }
  return { signer: sig.signer, path };
}

/** Xóa nét ký quá hạn, giữ dòng nhật ký (ai ký, lúc nào). Gọi khi quản trị mở Nhật ký và thỉnh thoảng khi lưu phiếu. */
export async function purgeOldSignatures(db: Db, now: Date = new Date()): Promise<number> {
  const before = new Date(now.getTime() - SIGNATURE_KEEP_DAYS * 86_400_000);
  const r = await db.orderEvent.updateMany({ where: { signature: { not: null }, createdAt: { lt: before } }, data: { signature: null } });
  return r.count;
}
