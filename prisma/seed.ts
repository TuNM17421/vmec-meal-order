// Dữ liệu MOCK cho giai đoạn 1. Không có dữ liệu bệnh nhân thật.
// Chạy: npm run db:seed (xóa sạch dữ liệu cũ rồi sinh lại).

import { randomBytes, randomInt } from "node:crypto";
import { PrismaClient, type Meal } from "@prisma/client";
import { hashPassword } from "../src/server/password";
import { mondayOf, toServiceDate, vnToday } from "../src/server/time";

const db = new PrismaClient();

/** 0 -> "A", 25 -> "Z", 26 -> "AA" ... */
function letterLabel(i: number): string {
  let s = "";
  let n = i + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

async function main() {
  await db.$executeRawUnsafe(
    `TRUNCATE "order_event", "tray_feedback", "meal_rating", "order_line", "meal_order", "menu_item", "admission", "room", "department", "dish", "diet_code", "restriction_tag", "meal_cutoff", "staff_session", "staff_user" RESTART IDENTITY CASCADE`,
  );

  await db.mealCutoff.createMany({
    data: [
      // Giờ chốt bếp xác nhận 11/11/2026: sáng trước 20:00 hôm trước, trưa 08:00, tối 14:00.
      { meal: "SANG", dayOffset: -1, time: "20:00", usualMax: 3 },
      { meal: "TRUA", dayOffset: 0, time: "08:00" },
      { meal: "TOI", dayOffset: 0, time: "14:00" },
    ],
  });

  await db.dietCode.createMany({
    data: [
      { code: "BT", name: "Bình thường (mock)" },
      { code: "GM", name: "Giảm muối (mock)" },
      { code: "DTD", name: "Kiêng đường (mock)" },
      { code: "MEM", name: "Ăn mềm (mock)" },
      { code: "LONG", name: "Ăn lỏng (mock)" },
    ],
  });

  await db.restrictionTag.createMany({
    data: [
      { code: "KIENG_BO", label: "Kiêng bò" },
      { code: "KIENG_HAI_SAN", label: "Kiêng hải sản" },
      { code: "AN_NHAT", label: "Ăn nhạt" },
      { code: "KHONG_MO", label: "Không mỡ" },
      { code: "KHONG_CAY", label: "Không cay" },
      { code: "CHAY", label: "Ăn chay" },
      { code: "HALAL", label: "Halal" },
    ],
  });

  const dishNames: [string, string, number][] = [
    ["Cháo thịt bằm", "chao", 35000],
    ["Cháo cá", "chao", 40000],
    ["Phở bò", "pho", 50000],
    ["Phở gà", "pho", 45000],
    ["Bún cá", "bun", 45000],
    ["Bánh mì trứng", "banhmi", 30000],
    ["Ngũ cốc", "ngucoc", 25000],
    ["Cơm gà luộc", "com", 55000],
    ["Cơm cá kho", "com", 55000],
    ["Cơm thịt rang", "com", 50000],
    ["Cơm đậu sốt cà chua", "com", 45000],
    ["Canh rau ngót cơm trắng", "com", 40000],
    ["Súp bí đỏ", "sup", 35000],
    // Tên dài để thử giao diện không tràn (khoảng 60 ký tự).
    ["Cháo thịt bằm bí đỏ cà rốt nấu nhừ kiểu truyền thống Hà Nội", "chao", 50000],
  ];
  // Chế độ ăn hợp với từng món (mock, để thử cảnh báo "Không hợp Ăn mềm").
  const ALL = ["BT", "GM", "DTD", "MEM", "LONG"];
  const dietsFor: Record<string, string[]> = {
    chao: ALL,
    sup: ALL,
    pho: ["BT", "GM", "DTD", "MEM"],
    bun: ["BT", "GM", "DTD"],
    banhmi: ["BT", "DTD"],
    ngucoc: ["BT", "GM", "MEM"],
    com: ["BT", "GM", "DTD"],
  };
  await db.dish.createMany({
    data: dishNames.map(([name, category, guestPrice]) => ({ name, category, guestPrice, diets: dietsFor[category] ?? [] })),
  });
  const dishes = await db.dish.findMany({ orderBy: { id: "asc" } });
  const byCat = (c: string[]) => dishes.filter((d) => c.includes(d.category));

  // 2 tuần thực đơn, bắt đầu từ thứ Hai tuần này.
  const start = toServiceDate(mondayOf(vnToday()));
  const menu: { serviceDate: Date; meal: Meal; dishId: number }[] = [];
  for (let day = 0; day < 14; day++) {
    const serviceDate = new Date(start.getTime() + day * 864e5);
    const rotate = <T,>(list: T[], k: number) => list.map((_, i) => list[(i + day + k) % list.length]);
    // Theo bếp: sáng khoảng 3 món, trưa và tối không quá 4 món, đổi theo ngày.
    for (const d of rotate(byCat(["chao", "pho", "bun", "banhmi", "ngucoc"]), 0).slice(0, 3)) menu.push({ serviceDate, meal: "SANG", dishId: d.id });
    for (const d of rotate(byCat(["com", "sup", "chao"]), 1).slice(0, 4)) menu.push({ serviceDate, meal: "TRUA", dishId: d.id });
    for (const d of rotate(byCat(["com", "sup", "chao"]), 3).slice(0, 4)) menu.push({ serviceDate, meal: "TOI", dishId: d.id });
  }
  await db.menuItem.createMany({ data: menu, skipDuplicates: true });

  // Khoa và phòng theo bảng phòng của viện (14/11/2026): 7 khu, 104 phòng.
  // Không có phòng số 13 ở nhiều tầng, thay bằng 12B.
  type Tier = "THUONG" | "VVIP" | "TONG_THONG";
  const range = (prefix: string, from: number, to: number, skip13 = false) =>
    Array.from({ length: to - from + 1 }, (_, k) => from + k).map((n) => (skip13 && n === 13 ? `${prefix}12B` : `${prefix}${String(n).padStart(2, "0")}`));
  const WARDS: { name: string; floor: number; rooms: [string[], Tier][]; patients: boolean }[] = [
    { name: "Nội trú nội", floor: 3, patients: true, rooms: [[range("PH3B.", 1, 2), "VVIP"], [range("PH3B.", 3, 15), "THUONG"]] },
    { name: "Nội trú ngoại", floor: 4, patients: true, rooms: [[[...range("PH4B.", 1, 12), "PH4B.12B", ...range("PH4B.", 14, 16)], "THUONG"]] },
    {
      name: "Nội trú sản",
      floor: 5,
      patients: false,
      rooms: [
        [range("PH5B.", 1, 5), "VVIP"],
        [[...range("PH5B.", 6, 12), "PH5B.12B"], "THUONG"],
        [range("PH5C.", 1, 7), "VVIP"],
        [range("PH5C.", 8, 17), "THUONG"],
      ],
    },
    {
      name: "Nội trú nhi",
      floor: 4,
      patients: false,
      rooms: [
        [["PH4C.02", "PH4C.04", "PH4C.06", "PH4C.07"], "VVIP"],
        [["PH4C.01", "PH4C.03", "PH4C.05", ...range("PH4C.", 8, 18, true)], "THUONG"],
      ],
    },
    { name: "Nội trú biệt thự", floor: 0, patients: false, rooms: [[range("PHV.", 1, 18, true), "TONG_THONG"]] },
    { name: "Phòng sinh", floor: 3, patients: false, rooms: [[["PH3C.05", "PH3C.06"], "THUONG"]] },
    { name: "Cấp cứu lưu", floor: 1, patients: false, rooms: [[range("PH1B.", 1, 5), "THUONG"]] },
  ];

  const occupied = [];
  let roomCount = 0;
  for (const w of WARDS) {
    const dep = await db.department.create({ data: { name: w.name, floor: w.floor } });
    const list = w.rooms.flatMap(([codes, tier]) => codes.map((code) => ({ code, tier }))).sort((x, y) => x.code.localeCompare(y.code, "en", { numeric: true }));
    for (const r of list) {
      const room = await db.room.create({ data: { code: r.code, tier: r.tier, departmentId: dep.id, qrToken: randomBytes(24).toString("base64url") } });
      roomCount++;
      if (w.patients) occupied.push(room);
    }
  }

  // Bệnh nhân mock: 4 người ở Nội trú nội và 4 ở Nội trú ngoại (mỗi phòng 1 người), các phòng khác để trống.
  const diets = ["BT", "BT", "GM", "DTD", "MEM", "LONG", "BT", "GM"];
  const toFill = occupied.filter((r, i, all) => all.slice(0, i).filter((x) => x.departmentId === r.departmentId).length < 4);
  for (const [i, room] of toFill.entries()) {
    await db.admission.create({
      data: {
        roomId: room.id,
        label: `Bệnh nhân ${letterLabel(i)}`,
        // Dữ liệu giả: PID mock TEST0001…, ngày sinh rải từ 1950 tới 2000.
        pid: `TEST${String(i + 1).padStart(4, "0")}`,
        gender: i % 2 ? "NU" : "NAM",
        birthDate: new Date(Date.UTC(1950 + ((i * 7) % 51), (i * 5) % 12, 1 + ((i * 11) % 28))),
        dietCode: diets[i % diets.length],
        // Bệnh nhân B có 5 mục kiêng khem để thử giao diện không tràn.
        restrictions:
          i === 1
            ? ["KIENG_BO", "KIENG_HAI_SAN", "AN_NHAT", "KHONG_MO", "KHONG_CAY"]
            : i % 6 === 0
              ? ["KIENG_BO"]
              : i % 5 === 0
                ? ["KIENG_HAI_SAN", "KHONG_CAY"]
                : [],
        verifyCode: String(randomInt(0, 10000)).padStart(4, "0"),
      },
    });
  }

  const staff: { username: string; displayName: string; role: "KITCHEN" | "PVP" | "NURSE" | "ADMIN" }[] = [
    { username: "bep", displayName: "BT 01", role: "KITCHEN" },
    { username: "pvp", displayName: "PVP 03", role: "PVP" },
    { username: "dieuduong", displayName: "ĐD 07", role: "NURSE" },
    { username: "admin", displayName: "QT 01", role: "ADMIN" },
  ];
  const seedPassword = process.env.SEED_STAFF_PASSWORD ?? "doi-mat-khau-ngay";
  for (const s of staff) {
    await db.staffUser.create({ data: { ...s, passwordHash: hashPassword(seedPassword) } });
  }

  console.log(
    `Đã sinh mock: ${WARDS.length} khoa, ${roomCount} phòng, ${toFill.length} lượt nằm viện, ${dishes.length} món, ${menu.length} dòng thực đơn từ ${start.toISOString().slice(0, 10)}, ${staff.length} tài khoản.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
