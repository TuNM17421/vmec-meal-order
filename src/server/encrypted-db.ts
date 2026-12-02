// Prisma extension: tự mã hóa các trường mật khi ghi và tự giải mã khi đọc, để code nghiệp vụ vẫn làm việc
// với chữ trần như cũ. Danh sách trường mật nằm ở ENCRYPTED_FIELDS bên dưới (xem docs/ma-hoa-du-lieu.md).
//
// - Ghi: mã hóa data của create, update, upsert, createMany, updateMany, kể cả ghi lồng qua quan hệ
//   (vd. tạo phiếu kèm lines). Ghi PID thì tự điền pid_hash (băm tra cứu) để tìm và chặn trùng.
// - Đọc: mọi chuỗi có tiền tố "enc1:" trong kết quả (kể cả include lồng nhau) được giải mã.
// - Tìm theo trường mật (where: { pid: "..." }) không chạy được vì bản mã mỗi lần một khác: dùng pidHash.
// - $queryRaw không đi qua extension: đừng đọc các cột mật bằng SQL thô.

import { Prisma, type PrismaClient } from "@prisma/client";
import { blindIndex, decrypt, encrypt, isEncrypted } from "./field-crypto";

/** Trường chuỗi được mã hóa, theo model. */
export const ENCRYPTED_FIELDS: Record<string, readonly string[]> = {
  Admission: ["pid", "fullName", "birthDate", "verifyCode"],
  OrderLine: ["note"],
  MealOrder: ["deliveryNote"],
  // reason: lý do gõ tay khi sửa phiếu sau giờ chốt, ghi chú khi giao không được.
  OrderEvent: ["signature", "reason"],
  MealRating: ["comment"],
  AppFeedback: ["comment"],
};

/** Trường JSON có chứa ghi chú gõ tự do: mọi khóa "note" bên trong được mã hóa (ảnh chụp phiếu trong lịch sử). */
export const JSON_NOTE_FIELDS: Record<string, readonly string[]> = {
  OrderEvent: ["before", "after"],
};

/** Trường mật cần băm tra cứu: ghi trường gốc thì điền luôn trường băm. */
export const BLIND_INDEX: Record<string, Record<string, string>> = {
  Admission: { pid: "pidHash" },
};

const relations: Record<string, Record<string, string>> = Object.fromEntries(
  Prisma.dmmf.datamodel.models.map((m) => [
    m.name,
    Object.fromEntries(m.fields.filter((f) => f.kind === "object").map((f) => [f.name, f.type])),
  ]),
);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

const encValue = (v: unknown): unknown => (typeof v === "string" ? encrypt(v) : v);

/** Mã hóa mọi chuỗi dưới khóa "note" trong giá trị JSON. skipEncrypted: bỏ qua giá trị đã là bản mã (lệnh mã hóa dữ liệu cũ). */
export function encryptJsonNotes(v: unknown, skipEncrypted = false): unknown {
  if (Array.isArray(v)) return v.map((x) => encryptJsonNotes(x, skipEncrypted));
  if (!isObj(v)) return v;
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => [
      k,
      k === "note" && typeof x === "string" ? (skipEncrypted && isEncrypted(x) ? x : encrypt(x)) : encryptJsonNotes(x, skipEncrypted),
    ]),
  );
}

/** Mã hóa data ghi vào model, đi cả vào các thao tác ghi lồng qua quan hệ. */
export function encryptData(model: string, data: unknown): unknown {
  if (Array.isArray(data)) return data.map((d) => encryptData(model, d));
  if (!isObj(data)) return data;
  const enc = ENCRYPTED_FIELDS[model] ?? [];
  const json = JSON_NOTE_FIELDS[model] ?? [];
  const bi = BLIND_INDEX[model] ?? {};
  const rel = relations[model] ?? {};
  const out: Obj = { ...data };
  for (const [k, v] of Object.entries(data)) {
    if (enc.includes(k)) {
      const plain = isObj(v) && "set" in v ? v.set : v;
      out[k] = isObj(v) && "set" in v ? { set: encValue(v.set) } : encValue(v);
      if (bi[k] && (typeof plain === "string" || plain === null)) out[bi[k]] = plain === null ? null : blindIndex(plain as string);
    } else if (json.includes(k)) {
      out[k] = encryptJsonNotes(v);
    } else if (rel[k] && isObj(v)) {
      out[k] = nested(rel[k], v);
    }
  }
  return out;
}

function nested(model: string, ops: Obj): Obj {
  const out: Obj = { ...ops };
  const each = (v: unknown, f: (x: Obj) => Obj) => (Array.isArray(v) ? v.map((x) => (isObj(x) ? f(x) : x)) : isObj(v) ? f(v) : v);
  if ("create" in ops) out.create = encryptData(model, ops.create);
  if (isObj(ops.createMany)) out.createMany = { ...ops.createMany, data: encryptData(model, ops.createMany.data) };
  if ("connectOrCreate" in ops) out.connectOrCreate = each(ops.connectOrCreate, (x) => ({ ...x, create: encryptData(model, x.create) }));
  if ("update" in ops) out.update = each(ops.update, (x) => ("data" in x ? { ...x, data: encryptData(model, x.data) } : (encryptData(model, x) as Obj)));
  if ("updateMany" in ops) out.updateMany = each(ops.updateMany, (x) => ({ ...x, data: encryptData(model, x.data) }));
  if ("upsert" in ops) out.upsert = each(ops.upsert, (x) => ({ ...x, create: encryptData(model, x.create), update: encryptData(model, x.update) }));
  return out;
}

let warned = false;

/**
 * Giải mã mọi bản mã trong kết quả truy vấn. Chuỗi có tiền tố "enc1:" mà giải mã không được (sai khóa, bị sửa,
 * hoặc một trường không mật tình cờ bắt đầu bằng "enc1:") thì để nguyên và ghi log, không làm sập màn hình.
 */
export function decryptDeep<T>(v: T): T {
  if (isEncrypted(v)) {
    try {
      return decrypt(v) as T;
    } catch (e) {
      if (!warned) console.error("Không giải mã được dữ liệu, kiểm tra DATA_ENCRYPTION_KEY:", (e as Error).message);
      warned = true;
      return v;
    }
  }
  if (Array.isArray(v)) return v.map(decryptDeep) as T;
  if (isObj(v)) {
    const o: Obj = v;
    for (const k of Object.keys(o)) o[k] = decryptDeep(o[k]);
  }
  return v;
}

/** Chặn tìm theo trường mật bằng chữ trần (không bao giờ khớp): báo lỗi ngay thay vì trả rỗng lặng lẽ. */
function guardWhere(model: string, where: unknown) {
  const enc = ENCRYPTED_FIELDS[model];
  if (!enc || !isObj(where)) return;
  for (const [k, v] of Object.entries(where)) {
    if (enc.includes(k) && v !== null && !(isObj(v) && Object.keys(v).length === 1 && "not" in v && v.not === null)) {
      throw new Error(`${model}.${k} đã mã hóa, không tìm theo giá trị được${BLIND_INDEX[model]?.[k] ? `: dùng ${BLIND_INDEX[model][k]}` : ""}`);
    }
    if ((k === "AND" || k === "OR" || k === "NOT") && v) for (const w of [v].flat()) guardWhere(model, w);
  }
}

export const fieldEncryption = Prisma.defineExtension({
  name: "field-encryption",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const a = (args ?? {}) as Obj;
        guardWhere(model, a.where);
        if ("data" in a) a.data = encryptData(model, a.data);
        if (operation === "upsert") {
          a.create = encryptData(model, a.create);
          a.update = encryptData(model, a.update);
        }
        return decryptDeep(await query(a as typeof args));
      },
    },
  },
});

/** Gắn mã hóa trường vào một PrismaClient. Kiểu giữ nguyên PrismaClient vì các trường vẫn là chuỗi. */
export function withFieldEncryption(client: PrismaClient): PrismaClient {
  return client.$extends(fieldEncryption) as unknown as PrismaClient;
}
