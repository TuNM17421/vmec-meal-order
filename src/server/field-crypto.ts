// Mã hóa dữ liệu mật trước khi lưu vào DB (PID, ngày sinh, mã đặt món, chữ ký, ghi chú gõ tự do).
// AES-256-GCM, mỗi giá trị một IV ngẫu nhiên; khóa lấy từ biến môi trường DATA_ENCRYPTION_KEY
// (32 byte, base64), không bao giờ nằm trong DB hay git. Mất khóa là mất dữ liệu đã mã hóa: xem docs/ma-hoa-du-lieu.md.
//
// Bản mã có dạng "enc1:<base64url(iv | tag | ciphertext)>". Giá trị không có tiền tố này là chữ trần
// (dữ liệu cũ chưa chạy scripts/encrypt-existing.ts) và được đọc nguyên như cũ.

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

export const ENC_PREFIX = "enc1:";
const IV_LEN = 12;
const TAG_LEN = 16;

type Keys = { enc: Buffer; mac: Buffer };
let cached: { raw: string; keys: Keys } | null = null;

/** Đọc và kiểm tra khóa. Hai khóa con (mã hóa, băm tra cứu) tách từ khóa gốc bằng HKDF. */
function keys(): Keys {
  const raw = process.env.DATA_ENCRYPTION_KEY?.trim() ?? "";
  if (cached && cached.raw === raw) return cached.keys;
  if (!raw) {
    throw new Error("Thiếu DATA_ENCRYPTION_KEY (32 byte, base64). Tạo bằng: openssl rand -base64 32. Xem docs/ma-hoa-du-lieu.md.");
  }
  const master = Buffer.from(raw, "base64");
  if (master.length !== 32) throw new Error("DATA_ENCRYPTION_KEY phải là 32 byte mã hóa base64 (openssl rand -base64 32).");
  const derive = (info: string) => Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), info, 32));
  const k = { enc: derive("vmec-meal/field-encryption/v1"), mac: derive("vmec-meal/blind-index/v1") };
  cached = { raw, keys: k };
  return k;
}

/** Kiểm tra khóa ngay lúc khởi động để lỗi cấu hình hiện sớm, không đợi tới lần ghi đầu tiên. */
export function assertEncryptionKey(): void {
  keys();
}

export function isEncrypted(v: unknown): v is string {
  return typeof v === "string" && v.startsWith(ENC_PREFIX);
}

/** Mã hóa luôn, kể cả chuỗi trông như bản mã (người dùng gõ "enc1:…" vẫn được lưu và đọc lại đúng). */
export function encrypt(plain: string): string {
  const iv = randomBytes(IV_LEN);
  const c = createCipheriv("aes-256-gcm", keys().enc, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ENC_PREFIX + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url");
}

/** Giải mã. Chữ trần (dữ liệu cũ) trả nguyên. Bản mã bị sửa hoặc sai khóa thì báo lỗi, không trả rác. */
export function decrypt(v: string): string {
  if (!isEncrypted(v)) return v;
  const buf = Buffer.from(v.slice(ENC_PREFIX.length), "base64url");
  if (buf.length < IV_LEN + TAG_LEN) throw new Error("Bản mã hỏng");
  const d = createDecipheriv("aes-256-gcm", keys().enc, buf.subarray(0, IV_LEN));
  d.setAuthTag(buf.subarray(IV_LEN, IV_LEN + TAG_LEN));
  return Buffer.concat([d.update(buf.subarray(IV_LEN + TAG_LEN)), d.final()]).toString("utf8");
}

/**
 * Băm tra cứu (blind index) cho PID: HMAC-SHA256 với khóa riêng, cùng PID ra cùng giá trị nên tìm đúng PID
 * và chặn nhận trùng được, nhưng không đọc ngược ra PID. Chỉ tìm khớp hoàn toàn, không tìm theo tiền tố.
 */
export function blindIndex(v: string): string {
  return createHmac("sha256", keys().mac).update(v.normalize("NFC").trim()).digest("base64url");
}
