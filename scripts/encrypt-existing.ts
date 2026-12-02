// Mã hóa dữ liệu mật đã lưu chữ trần trước khi có mã hóa trường (migration 20261125100000_ma_hoa_du_lieu_mat),
// và điền pid_hash cho lượt nằm viện cũ. Chạy một lần sau "npm run db:deploy": npm run db:encrypt
// Chạy lại bao nhiêu lần cũng được: giá trị đã là bản mã thì bỏ qua.

import { PrismaClient, type Prisma } from "@prisma/client";
import { assertEncryptionKey, blindIndex, decrypt, encrypt, isEncrypted } from "../src/server/field-crypto";
import { BLIND_INDEX, ENCRYPTED_FIELDS, JSON_NOTE_FIELDS, encryptJsonNotes } from "../src/server/encrypted-db";

try {
  process.loadEnvFile(".env");
} catch {
  // Không có .env: dùng biến môi trường sẵn có.
}

type Row = Record<string, unknown> & { id: number };
type Delegate = {
  findMany(a: { select: Record<string, true> }): Promise<Row[]>;
  update(a: { where: { id: number }; data: Record<string, unknown> }): Promise<unknown>;
};

export async function encryptExisting(db: PrismaClient): Promise<Record<string, number>> {
  assertEncryptionKey();
  const models = [...new Set([...Object.keys(ENCRYPTED_FIELDS), ...Object.keys(JSON_NOTE_FIELDS)])];
  return db.$transaction(
    async (tx) => {
      // Cho phép ghi đè chữ trần bằng bản mã trong lịch sử phiếu (order_event chỉ thêm, xem migration).
      await tx.$executeRawUnsafe(`SELECT set_config('app.encrypt_maintenance', 'on', true)`);
      const counts: Record<string, number> = {};
      for (const model of models) {
        const enc = ENCRYPTED_FIELDS[model] ?? [];
        const json = JSON_NOTE_FIELDS[model] ?? [];
        const bi = BLIND_INDEX[model] ?? {};
        const select: Record<string, true> = { id: true };
        for (const f of [...enc, ...json, ...Object.values(bi)]) select[f] = true;
        const delegate = (tx as unknown as Record<string, Delegate>)[model[0].toLowerCase() + model.slice(1)];
        let n = 0;
        for (const row of await delegate.findMany({ select })) {
          const data: Record<string, unknown> = {};
          for (const f of enc) {
            const v = row[f];
            if (typeof v !== "string") continue;
            if (!isEncrypted(v)) data[f] = encrypt(v);
            const hashField = bi[f];
            if (hashField) {
              const h = blindIndex(decrypt(v));
              if (row[hashField] !== h) data[hashField] = h;
            }
          }
          for (const f of json) {
            if (row[f] == null) continue;
            const next = encryptJsonNotes(row[f], true);
            if (JSON.stringify(next) !== JSON.stringify(row[f])) data[f] = next as Prisma.InputJsonValue;
          }
          if (Object.keys(data).length) {
            await delegate.update({ where: { id: row.id }, data });
            n++;
          }
        }
        counts[model] = n;
      }
      return counts;
    },
    { timeout: 10 * 60_000, maxWait: 30_000 },
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = new PrismaClient();
  encryptExisting(db)
    .then((counts) => {
      for (const [model, n] of Object.entries(counts)) console.log(`${model}: mã hóa ${n} dòng`);
      console.log("Xong.");
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
