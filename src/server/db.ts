import { Prisma, PrismaClient } from "@prisma/client";
import { currentDevice } from "./device-id";
import { withFieldEncryption } from "./encrypted-db";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Các trường mật (PID, ngày sinh, mã đặt món, chữ ký, ghi chú) tự mã hóa khi ghi, giải mã khi đọc: xem encrypted-db.ts.
const base = globalForPrisma.prisma ?? withFieldEncryption(new PrismaClient());

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = base;

const tagDevice = (c: Prisma.TransactionClient | PrismaClient, device: string) => c.$executeRaw`SELECT set_config('app.device', ${device}, true)`;

/**
 * Mọi giao dịch ghi kèm mã máy (SET LOCAL app.device), để trigger ghi live_change biết thay đổi do máy nào
 * (xem server/live.ts): màn hình không báo "Có thay đổi mới từ máy khác" cho chính thay đổi của mình.
 * Các thao tác ghi quan trọng (phiếu, lượt nằm viện, giao suất, thực đơn) đều chạy trong $transaction.
 * Ghi lẻ ngoài giao dịch không có mã máy, được coi như của máy khác (chỉ làm màn tải lại thêm một lần).
 */
const transaction = (async (arg: unknown, opts?: unknown) => {
  const device = await currentDevice();
  const tx = base.$transaction.bind(base) as (a: unknown, o?: unknown) => Promise<unknown>;
  if (!device) return tx(arg, opts);
  if (Array.isArray(arg)) {
    const res = (await tx([tagDevice(base, device), ...arg], opts)) as unknown[];
    return res.slice(1);
  }
  const fn = arg as (t: Prisma.TransactionClient) => Promise<unknown>;
  return tx(async (t: Prisma.TransactionClient) => {
    await tagDevice(t, device);
    return fn(t);
  }, opts);
}) as PrismaClient["$transaction"];

export const db: PrismaClient = new Proxy(base, {
  get(target, prop, receiver) {
    if (prop === "$transaction") return transaction;
    return Reflect.get(target, prop, receiver);
  },
});
