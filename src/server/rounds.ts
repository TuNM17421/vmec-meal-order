// Phục vụ phòng (PVP02, PVP04, PVP05) và bảng điều phối của bếp (BEP01).
// PVP lên tận phòng chưa đặt hoặc có phiếu cần chọn lại, hỏi người bệnh rồi nhập giúp cả 3 bữa của một ngày.
// PVP chỉ sửa được trước giờ chốt (sau giờ chốt là việc của điều dưỡng hoặc bếp, phải ghi lý do).

import type { Meal, MenuTrack, PrismaClient } from "@prisma/client";
import { TRAY_CHOICES, TRAY_CHOICE_LABEL, guestPrices, isTrayMeal, mealOptions, type MealOption } from "./options";
import { OrderError } from "./errors";
import { MEALS } from "./menu";
import { saveOrder, type Actor } from "./orders";
import { cutoffInstant, formatServiceDate, isPastCutoff, toServiceDate } from "./time";
import { maybeConflicts, maybeTraits, traitConflicts } from "./traits";
import { lateChangeWhere } from "./delivery";

type Db = PrismaClient;

export type SlotDish = MealOption;

export type RoomMeal = {
  meal: Meal;
  orderId: number | null;
  version: number | null;
  needsReview: boolean;
  patient: { dishId: number; name: string; tags: string[]; choices: string[]; note: string | null; onMenu: boolean } | null;
  guests: { dishId: number; name: string; quantity: number }[];
};

export type WardRoom = {
  roomId: number;
  roomCode: string;
  admission: {
    id: number;
    label: string;
    dietCode: string;
    dietName: string;
    restrictions: string[];
    meals: RoomMeal[];
    /** Món suất bệnh nhân hôm nay theo bữa (để "sao chép đơn hôm nay" cho ngày mai). */
    today: Partial<Record<Meal, number>>;
  } | null;
};

export type WardMeals = {
  date: string;
  /** Thực đơn của khoa (Chung hoặc Ở cữ). */
  track: MenuTrack;
  /** dishes: lựa chọn suất bệnh nhân theo thực đơn của khoa; guestDishes: suất khách theo thực đơn Chung. */
  slots: { meal: Meal; label: string; cutoffAt: Date; locked: boolean; dishes: SlotDish[]; guestDishes: SlotDish[]; guestPrice: number }[];
  rooms: WardRoom[];
};

/** Mọi phòng của một khoa với phiếu 3 bữa của một ngày, kèm thực đơn và giờ chốt từng bữa. */
export async function wardMeals(
  db: Db,
  params: { departmentId: number; date: string; today?: string; now?: Date },
): Promise<WardMeals> {
  const now = params.now ?? new Date();
  const serviceDate = toServiceDate(params.date);
  const todayDate = params.today && params.today !== params.date ? toServiceDate(params.today) : null;
  const dept = await db.department.findUnique({ where: { id: params.departmentId }, select: { menuTrack: true } });
  const track = dept?.menuTrack ?? "CHUNG";
  const [rules, options, guestOptions, prices, rooms] = await Promise.all([
    db.mealCutoff.findMany().then((rs) => new Map(rs.map((r) => [r.meal, r]))),
    mealOptions(db, { date: params.date, track }),
    track === "CHUNG" ? null : mealOptions(db, { date: params.date, track: "CHUNG" }),
    guestPrices(db),
    db.room.findMany({
      where: { departmentId: params.departmentId, active: true },
      orderBy: { code: "asc" },
      include: {
        admissions: {
          where: { dischargedAt: null },
          include: {
            diet: true,
            orders: {
              where: { serviceDate: todayDate ? { in: [serviceDate, todayDate] } : serviceDate, status: "OPEN" },
              include: { lines: { include: { dish: true } } },
            },
          },
        },
      },
    }),
  ]);
  const slots = MEALS.map(({ meal, label }) => {
    const rule = rules.get(meal);
    if (!rule) throw new OrderError("NO_CUTOFF_CONFIG", `Chưa cấu hình giờ chốt cho bữa ${meal}`);
    return {
      meal,
      label,
      cutoffAt: cutoffInstant(serviceDate, rule),
      locked: isPastCutoff(serviceDate, rule, now),
      dishes: options.get(meal) ?? [],
      guestDishes: (guestOptions ?? options).get(meal) ?? [],
      guestPrice: prices[meal],
    };
  });
  const onMenu = (meal: Meal, dishId: number) => slots.find((s) => s.meal === meal)!.dishes.some((d) => d.dishId === dishId);
  return {
    date: params.date,
    track,
    slots,
    rooms: rooms.map((r) => {
      const a = r.admissions[0];
      if (!a) return { roomId: r.id, roomCode: r.code, admission: null };
      const day = a.orders.filter((o) => formatServiceDate(o.serviceDate) === params.date);
      const today = a.orders.filter((o) => todayDate && formatServiceDate(o.serviceDate) === params.today);
      return {
        roomId: r.id,
        roomCode: r.code,
        admission: {
          id: a.id,
          label: a.label,
          dietCode: a.dietCode,
          dietName: a.diet.name,
          restrictions: a.restrictions,
          today: Object.fromEntries(
            today.map((o) => [o.meal, o.lines.find((l) => l.kind === "PATIENT")?.dishId]).filter(([, d]) => d),
          ),
          meals: MEALS.map(({ meal }) => {
            const o = day.find((x) => x.meal === meal);
            const p = o?.lines.find((l) => l.kind === "PATIENT");
            return {
              meal,
              orderId: o?.id ?? null,
              version: o?.version ?? null,
              needsReview: o?.needsReview ?? false,
              patient: p ? { dishId: p.dishId, name: p.dish.name, tags: p.tags, choices: p.choices, note: p.note, onMenu: onMenu(meal, p.dishId) } : null,
              guests: (o?.lines ?? []).filter((l) => l.kind === "GUEST").map((l) => ({ dishId: l.dishId, name: l.dish.name, quantity: l.quantity })),
            };
          }),
        },
      };
    }),
  };
}

/** Phòng cần PVP lên hỏi: còn bữa chưa chốt mà chưa đặt, hoặc có phiếu cần chọn lại. */
export function roomTodo(room: WardRoom, slots: WardMeals["slots"]) {
  if (!room.admission) return { missing: 0, review: 0 };
  let missing = 0;
  let review = 0;
  for (const m of room.admission.meals) {
    const slot = slots.find((s) => s.meal === m.meal)!;
    if (slot.locked || !slot.dishes.length) continue;
    if (!m.orderId) missing++;
    else if (m.needsReview) review++;
  }
  return { missing, review };
}

export type PvpMealInput = {
  meal: Meal;
  version: number | null;
  patientDishId: number;
  tags: string[];
  choices?: string[];
  note?: string;
  guests: { dishId: number; quantity: number }[];
};

/**
 * PVP lưu các bữa vừa hỏi của một phòng. Mỗi bữa lưu riêng (một phiếu một giao dịch) để một bữa
 * bị từ chối (vừa qua giờ chốt, người nhà vừa sửa) không làm mất các bữa còn lại.
 */
export async function pvpSaveRoom(
  db: Db,
  params: { admissionId: number; date: string; meals: PvpMealInput[]; confirmLargeGuestCount?: boolean; actor: Actor; now?: Date },
): Promise<{ saved: Meal[]; failed: { meal: Meal; code: string; message: string }[] }> {
  const saved: Meal[] = [];
  const failed: { meal: Meal; code: string; message: string }[] = [];
  for (const m of params.meals) {
    try {
      await saveOrder(db, {
        admissionId: params.admissionId,
        serviceDate: params.date,
        meal: m.meal,
        expectedVersion: m.version,
        patient: { dishId: m.patientDishId, tags: m.tags, choices: m.choices ?? [], note: m.note || undefined },
        guests: m.guests.filter((g) => g.quantity > 0).map((g) => ({ dishId: g.dishId, quantity: g.quantity })),
        confirmLargeGuestCount: params.confirmLargeGuestCount ?? false,
        actor: params.actor,
        now: params.now,
      });
      saved.push(m.meal);
    } catch (e) {
      if (!(e instanceof OrderError)) throw e;
      failed.push({ meal: m.meal, code: e.code, message: e.message });
    }
  }
  return { saved, failed };
}

// ---------------------------------------------------------------- Bảng điều phối của bếp (BEP01)

type Snap = { lines: { kind: string; dishId: number; quantity: number }[] } | null;

/** Mô tả ngắn một lần đổi sau giờ chốt: "Cơm bò xào → Cơm gà luộc", "Khách Cơm rang 1 → 2". */
function describeChange(before: Snap, after: Snap, name: (id: number) => string): string {
  if (!after) return "Hủy";
  if (!before) {
    const p = after.lines.find((l) => l.kind === "PATIENT");
    return `Thêm phiếu: ${p ? name(p.dishId) : ""}`;
  }
  const parts: string[] = [];
  const bp = before?.lines.find((l) => l.kind === "PATIENT");
  const ap = after.lines.find((l) => l.kind === "PATIENT");
  if (bp && ap && bp.dishId !== ap.dishId) parts.push(`${name(bp.dishId)} → ${name(ap.dishId)}`);
  const g = (s: Snap) => new Map((s?.lines ?? []).filter((l) => l.kind === "GUEST").map((l) => [l.dishId, l.quantity]));
  const bg = g(before);
  const ag = g(after);
  for (const id of new Set([...bg.keys(), ...ag.keys()])) {
    const x = bg.get(id) ?? 0;
    const y = ag.get(id) ?? 0;
    if (x !== y) parts.push(`Khách ${name(id)} ${x} → ${y}`);
  }
  return parts.join(" · ") || "Sửa lưu ý";
}

export async function kitchenBoard(db: Db, params: { date: string; meal: Meal; now?: Date }) {
  const now = params.now ?? new Date();
  const serviceDate = toServiceDate(params.date);
  const rule = await db.mealCutoff.findUnique({ where: { meal: params.meal } });
  if (!rule) throw new OrderError("NO_CUTOFF_CONFIG", `Chưa cấu hình giờ chốt cho bữa ${params.meal}`);
  const cutoffAt = cutoffInstant(serviceDate, rule);
  const [admissions, orders, tags, diets, dishes, menuItems] = await Promise.all([
    db.admission.findMany({ where: { dischargedAt: null }, include: { room: { include: { department: true } } } }),
    db.mealOrder.findMany({
      where: { serviceDate, meal: params.meal, status: "OPEN" },
      include: {
        lines: { include: { dish: true } },
        room: true,
        admission: true,
        // Đổi sau giờ chốt: chỉ điều dưỡng hoặc bếp làm được, luôn kèm lý do.
        events: {
          where: lateChangeWhere(cutoffAt),
          orderBy: { createdAt: "desc" },
        },
      },
    }),
    db.restrictionTag.findMany(),
    db.dietCode.findMany({ orderBy: { code: "asc" } }),
    db.dish.findMany({ select: { id: true, name: true } }),
    db.menuItem.findMany({ where: { serviceDate, meal: params.meal }, include: { dish: true }, orderBy: { id: "asc" } }),
  ]);
  const tagLabel = new Map(tags.map((t) => [t.code, t.label]));
  // Món của phiếu trùng kiêng (theo thẻ bếp gắn) hoặc có thể trùng (theo gợi ý AI chưa duyệt). Mâm: xét từng thành phần.
  const clashOf = (dish: { mamTrack: MenuTrack | null; name: string; traits: string[]; traitsSet: boolean; traitsSuggested: string[]; traitsSuggestedAt: Date | null }, restricted: string[]) => {
    const parts = dish.mamTrack ? menuItems.filter((i) => i.track === dish.mamTrack).map((i) => i.dish) : [dish];
    const sure: string[] = [];
    const maybe: string[] = [];
    for (const d of parts) {
      const t = { traits: d.traits, tagged: d.traitsSet, maybe: maybeTraits(d) };
      const prefix = dish.mamTrack ? `${d.name}: ` : "";
      const low = (r: string) => (prefix ? `${prefix}${r.charAt(0).toLowerCase()}${r.slice(1)}` : r);
      for (const r of traitConflicts(t, restricted)) sure.push(low(r));
      for (const r of maybeConflicts(t, restricted)) maybe.push(low(r));
    }
    return { sure, maybe };
  };
  const dishName = new Map(dishes.map((d) => [d.id, d.name]));

  const byDish = new Map<number, { name: string; patient: number; guest: number }>();
  // Suất bệnh nhân của từng món chia theo chế độ ăn: cùng một món, bếp nấu riêng phần giảm muối, kiêng đường…
  const dishDiet = new Map<number, Map<string, number>>();
  // Lựa chọn trong suất cơm (gạo lứt, sữa chua): tổng số suất bệnh nhân chọn, để bếp chuẩn bị.
  const byChoice = new Map<string, number>();
  const byDiet = new Map<string, number>();
  // Kiêng khem: luôn lấy kiêng khem điều dưỡng khai cho người bệnh, cộng nhãn và ghi chú riêng của phiếu.
  // clash: món trùng kiêng chắc chắn (đỏ, bếp đổi món trong suất); maybe: AI gợi ý, bếp chưa xác nhận thẻ.
  const notes: { roomCode: string; dish: string; tags: string[]; note: string | null; clash: string[]; maybe: string[] }[] = [];
  // Suất cơm: số người bệnh đổi trong suất cơm theo từng suất cơm (chung, ở cữ).
  const trayChoices = new Map<number, Map<string, number>>();
  // Người sửa: tên nhân viên theo actorId; người nhà tự đổi qua QR thì không có tài khoản.
  const actorIds = [...new Set(orders.flatMap((o) => o.events.map((e) => e.actorId)).filter((x): x is number => x != null))];
  const actors = new Map(
    (actorIds.length ? await db.staffUser.findMany({ where: { id: { in: actorIds } }, select: { id: true, displayName: true } }) : []).map((s) => [s.id, s.displayName]),
  );
  const changed: { roomCode: string; text: string; at: Date; reason: string | null; by: string | null; channel: string }[] = [];
  for (const o of orders) {
    for (const l of o.lines) {
      const row = byDish.get(l.dishId) ?? { name: l.dish.name, patient: 0, guest: 0 };
      if (l.kind === "PATIENT") row.patient += l.quantity;
      else row.guest += l.quantity;
      byDish.set(l.dishId, row);
    }
    const p = o.lines.find((l) => l.kind === "PATIENT");
    if (p) {
      for (const c of p.choices) {
        byChoice.set(c, (byChoice.get(c) ?? 0) + 1);
        const m = trayChoices.get(p.dishId) ?? new Map<string, number>();
        m.set(c, (m.get(c) ?? 0) + 1);
        trayChoices.set(p.dishId, m);
      }
      byDiet.set(o.admission.dietCode, (byDiet.get(o.admission.dietCode) ?? 0) + 1);
      const dd = dishDiet.get(p.dishId) ?? new Map<string, number>();
      dd.set(o.admission.dietCode, (dd.get(o.admission.dietCode) ?? 0) + p.quantity);
      dishDiet.set(p.dishId, dd);
      const restricted = [...new Set([...o.admission.restrictions, ...p.tags])];
      if (restricted.length || p.note) {
        const c = clashOf(p.dish, restricted);
        notes.push({ roomCode: o.room.code, dish: p.dish.name, tags: restricted.map((t) => tagLabel.get(t) ?? t), note: p.note, clash: c.sure, maybe: c.maybe });
      }
    }
    for (const e of o.events) {
      changed.push({
        roomCode: o.room.code,
        text: describeChange(e.before as Snap, e.after as Snap, (id) => dishName.get(id) ?? `Món ${id}`),
        at: e.createdAt,
        reason: e.reason,
        by: e.actorId != null ? (actors.get(e.actorId) ?? null) : null,
        channel: e.channel,
      });
    }
  }
  const ordered = new Set(orders.map((o) => o.admissionId));
  const unordered = admissions
    .filter((a) => !ordered.has(a.id))
    .map((a) => ({ roomCode: a.room.code, department: a.room.department.name.replace("Khoa ", "") }))
    .sort((a, b) => a.roomCode.localeCompare(b.roomCode));
  // Thành phần của mỗi suất cơm trong bữa, kèm số suất bếp phải nấu (cơm trắng và gạo lứt, hoa quả và sữa chua tách riêng).
  const trays = new Map<number, { name: string; count: number }[]>();
  if (isTrayMeal(params.meal)) {
    const menus = await Promise.all((["CHUNG", "O_CU"] as const).map((track) => mealOptions(db, { date: params.date, track, meals: [params.meal] })));
    for (const m of menus) {
      const tray = m.get(params.meal)?.find((x) => x.kind === "MAM");
      const row = tray && byDish.get(tray.dishId);
      if (!tray || !row) continue;
      trays.set(tray.dishId, trayParts(tray.components, row.patient + row.guest, trayChoices.get(tray.dishId) ?? new Map()));
    }
  }
  const dishRows = [...byDish.entries()]
    .map(([id, d]): { name: string; patient: number; guest: number; diets: { code: string; name: string; count: number }[]; parts?: { name: string; count: number }[] } => {
      const parts = trays.get(id);
      const dd = dishDiet.get(id);
      // Theo thứ tự chế độ ăn trong danh mục, giống khối tổng theo chế độ ăn.
      const byDietRow = diets.map((x) => ({ code: x.code, name: x.name, count: dd?.get(x.code) ?? 0 })).filter((x) => x.count > 0);
      return parts?.length ? { ...d, diets: byDietRow, parts } : { ...d, diets: byDietRow };
    })
    .sort((a, b) => b.patient + b.guest - (a.patient + a.guest) || a.name.localeCompare(b.name, "vi"));
  return {
    date: params.date,
    meal: params.meal,
    cutoffAt,
    locked: now >= cutoffAt,
    openAdmissions: admissions.length,
    roomsOrdered: orders.length,
    totalPatient: dishRows.reduce((s, d) => s + d.patient, 0),
    totalGuest: dishRows.reduce((s, d) => s + d.guest, 0),
    dishes: dishRows,
    choices: TRAY_CHOICES.map((c) => ({ code: c.code, label: c.label, instead: c.instead, count: byChoice.get(c.code) ?? 0 })).filter((c) => c.count > 0),
    diets: diets.map((d) => ({ code: d.code, name: d.name, count: byDiet.get(d.code) ?? 0 })).filter((d) => d.count > 0),
    // Phiếu trùng kiêng lên đầu để bếp đổi món trong suất trước.
    notes: notes.sort((a, b) => Number(b.clash.length > 0) - Number(a.clash.length > 0) || Number(b.maybe.length > 0) - Number(a.maybe.length > 0) || a.roomCode.localeCompare(b.roomCode)),
    changed: changed.sort((a, b) => b.at.getTime() - a.at.getTime()),
    unordered,
  };
}

const RICE = /cơm\s*trắng|gạo\s*lứt/i;
const FRUIT = /hoa\s*quả|sữa\s*chua/i;

/**
 * Thành phần một suất cơm kèm số suất: món của bữa mỗi món đủ số suất cơm; dòng "Cơm trắng/gạo lứt" và "Hoa quả (sữa chua)"
 * tách theo lựa chọn của người bệnh (khách luôn ăn cơm trắng, hoa quả).
 */
export function trayParts(components: string[], total: number, choices: Map<string, number>): { name: string; count: number }[] {
  const out = components.filter((c) => !RICE.test(c) && !FRUIT.test(c)).map((name) => ({ name, count: total }));
  for (const c of TRAY_CHOICES) {
    const picked = Math.min(total, choices.get(c.code) ?? 0);
    const has = components.some((x) => (c.code === "GAO_LUT" ? RICE : FRUIT).test(x));
    if (!has && !picked) continue;
    out.push({ name: c.instead, count: total - picked });
    if (picked) out.push({ name: c.label, count: picked });
  }
  return out.filter((x) => x.count > 0);
}

/** Phiếu từng phòng của một bữa, để in phiếu tích món và bảng kê suất khách. */
export async function kitchenTickets(db: Db, params: { date: string; meal: Meal }) {
  const price = (await guestPrices(db))[params.meal];
  const [orders, tags] = await Promise.all([
    db.mealOrder.findMany({
      where: { serviceDate: toServiceDate(params.date), meal: params.meal, status: "OPEN" },
      include: { lines: { include: { dish: true } }, room: { include: { department: true } }, admission: { include: { diet: true } } },
      orderBy: [{ room: { department: { floor: "asc" } } }, { room: { departmentId: "asc" } }, { room: { code: "asc" } }],
    }),
    db.restrictionTag.findMany(),
  ]);
  const tagLabel = new Map(tags.map((t) => [t.code, t.label]));
  return orders.map((o) => {
    const p = o.lines.find((l) => l.kind === "PATIENT");
    const guests = o.lines
      .filter((l) => l.kind === "GUEST")
      .map((l) => ({ name: l.dish.name, quantity: l.quantity, price, total: l.quantity * price }));
    return {
      orderId: o.id,
      roomCode: o.room.code,
      department: o.room.department.name,
      label: o.admission.label,
      dietCode: o.admission.dietCode,
      dietName: o.admission.diet.name,
      floor: o.room.department.floor,
      patient: p
        ? {
            name: p.dish.name,
            // Lựa chọn trong suất cơm (in chữ thường, có ô tích) tách khỏi kiêng khem (in đậm "KIÊNG:").
            choices: p.choices.map((c) => TRAY_CHOICE_LABEL[c] ?? c),
            restrictions: [...new Set([...o.admission.restrictions, ...p.tags])].map((t) => tagLabel.get(t) ?? t),
            note: p.note,
          }
        : null,
      guests,
      guestTotal: guests.reduce((s, g) => s + g.total, 0),
    };
  });
}
