import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { OrderError } from "./errors";
import { createGate } from "./rate-limit";

/** Băm đồng bộ: chỉ cho seed và thao tác quản trị (hiếm). Đường đăng nhập dùng bản bất đồng bộ bên dưới. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt:${salt.toString("base64")}:${hash.toString("base64")}`;
}

// scrypt cố tình tốn CPU. Chạy ở luồng phụ, tối đa 2 việc một lúc (VPS 2 vCPU, còn chỗ cho ảnh và DB),
// 40 việc chờ; đông hơn thì báo bận thay vì kéo chậm cả app.
const gate = createGate(2, 40);

async function derive(password: string, salt: Buffer, length: number): Promise<Buffer> {
  const r = await gate(() => new Promise<Buffer>((ok, fail) => scrypt(password, salt, length, (e, key) => (e ? fail(e) : ok(key)))));
  if (!r) throw new OrderError("TOO_MANY_REQUESTS", "Hệ thống đang bận, thử lại sau một phút");
  return r.value;
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt:${salt.toString("base64")}:${(await derive(password, salt, 64)).toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, hashB64] = stored.split(":");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await derive(password, Buffer.from(saltB64, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

export const PASSWORD_MIN = 8;
/** Từ hay gặp trong mật khẩu dễ đoán. Mật khẩu chỉ gồm các từ này và số, ký hiệu thì bị từ chối. */
const COMMON = ["password", "matkhau", "passw0rd", "qwerty", "qwertyuiop", "asdfgh", "abc", "abcd", "abcdef", "admin", "welcome", "iloveyou", "vinmec", "benhvien", "suatan", "bep", "pvp", "dieuduong", "phucvuphong"];

/** Lý do mật khẩu mới không dùng được, hoặc null. */
export function passwordProblem(password: string, username: string): string | null {
  if (password.length < PASSWORD_MIN) return `Mật khẩu mới cần ít nhất ${PASSWORD_MIN} ký tự`;
  if (!/\p{L}/u.test(password) || !/\d/.test(password)) return "Mật khẩu mới cần có cả chữ và số";
  const plain = password.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();
  if (username.length >= 3 && plain.includes(username.toLowerCase())) return "Mật khẩu mới không được chứa tên đăng nhập";
  let rest = plain.replace(/[^\p{L}\d]/gu, "");
  for (const w of [...COMMON].sort((a, b) => b.length - a.length)) rest = rest.split(w).join("");
  if (!/\p{L}/u.test(rest) || new Set(plain).size < 5) return "Mật khẩu mới quá dễ đoán, chọn mật khẩu khác";
  return null;
}
