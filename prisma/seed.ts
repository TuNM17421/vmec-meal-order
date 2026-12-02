// Dữ liệu MOCK cho giai đoạn 1. Không có dữ liệu bệnh nhân thật.
// Chạy: npm run db:seed (xóa sạch dữ liệu cũ rồi sinh lại).

import { randomBytes } from "node:crypto";
import { PrismaClient, type Meal, type MenuTrack } from "@prisma/client";
import { withFieldEncryption } from "../src/server/encrypted-db";
import { guessCategory } from "../src/app/[lang]/(staff)/kitchen/categories";
import { normalizeDishName } from "../src/server/menu";
import { SEED_MENU } from "./seed-menu";
import { hashPassword } from "../src/server/password";
import { toServiceDate } from "../src/server/time";

const db = withFieldEncryption(new PrismaClient());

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
    `TRUNCATE "order_event", "tray_feedback", "meal_rating", "order_line", "meal_order", "menu_item", "admission", "room", "department", "dish", "diet_code", "restriction_tag", "meal_cutoff", "staff_session", "staff_department", "staff_user" RESTART IDENTITY CASCADE`,
  );

  await db.mealCutoff.createMany({
    data: [
      // Giờ chốt bếp xác nhận 11/11/2026: sáng trước 20:00 hôm trước, trưa 08:00, tối 14:00.
      // Giá suất khách theo bữa (11/2026): sáng 60.000 đ, trưa và tối 120.000 đ một suất.
      { meal: "SANG", dayOffset: -1, time: "20:00", usualMax: 3, guestPrice: 60000 },
      { meal: "TRUA", dayOffset: 0, time: "08:00", usualMax: 6, guestPrice: 120000 },
      { meal: "TOI", dayOffset: 0, time: "14:00", usualMax: 6, guestPrice: 120000 },
    ],
  });

  await db.dietCode.createMany({
    data: [
      { code: "BT", name: "Bình thường" },
      { code: "GM", name: "Giảm muối" },
      { code: "DTD", name: "Kiêng đường" },
      { code: "MEM", name: "Ăn mềm" },
      { code: "LONG", name: "Ăn lỏng" },
    ],
  });

  await db.restrictionTag.createMany({
    data: [
      { code: "KIENG_BO", label: "Kiêng bò" },
      { code: "KIENG_HAI_SAN", label: "Kiêng hải sản", patientSelectable: true },
      { code: "AN_NHAT", label: "Ăn nhạt" },
      { code: "KHONG_MO", label: "Không mỡ" },
      { code: "KHONG_CAY", label: "Không cay" },
      { code: "CHAY", label: "Ăn chay", patientSelectable: true },
      { code: "HALAL", label: "Halal", patientSelectable: true },
      { code: "DI_UNG", label: "Dị ứng", patientSelectable: true },
    ],
  });

  // Chế độ ăn hợp với từng nhóm món (mock, để thử cảnh báo "Không hợp Ăn mềm"). Suất cơm không gắn chế độ: hợp mọi chế độ.
  const ALL = ["BT", "GM", "DTD", "MEM", "LONG"];
  const dietsFor: Record<string, string[]> = {
    chao: ALL,
    sup: ALL,
    pho: ["BT", "GM", "DTD", "MEM"],
    bun: ["BT", "GM", "DTD"],
    banhmi: ["BT", "DTD"],
    ngucoc: ["BT", "GM", "MEM"],
    com: ["BT", "GM", "DTD"],
    khac: ["BT", "GM", "DTD"],
  };
  // Suất cơm của từng loại thực đơn: món trưa, tối của ngày là thành phần của suất cơm.
  await db.dish.createMany({
    data: [
      { name: "Suất cơm", category: "Suất cơm", mamTrack: "CHUNG" },
      { name: "Suất cơm ở cữ", category: "Suất cơm", mamTrack: "O_CU" },
    ],
  });
  // Món thường trực: sáng luôn có cháo thịt lợn và ngũ cốc; trưa, tối gọi thay suất cơm, không tính thêm phí.
  const STANDING: [string, string, Meal[]][] = [
    ["Cháo thịt lợn", "chao", ["SANG", "TRUA", "TOI"]],
    ["Ngũ cốc + sữa nóng", "ngucoc", ["SANG"]],
    ["Gà ác hầm hạt sen thuốc bắc kèm cơm", "com", ["TRUA", "TOI"]],
    ["Mỳ Ý hải sản", "bun", ["TRUA", "TOI"]],
    ["Mỳ Ý sốt bò bằm", "bun", ["TRUA", "TOI"]],
    ["Cháo gà", "chao", ["TRUA", "TOI"]],
    ["Cháo bò", "chao", ["TRUA", "TOI"]],
    ["Cháo tôm", "chao", ["TRUA", "TOI"]],
    ["Cháo chim", "chao", ["TRUA", "TOI"]],
    ["Cơm rang", "com", ["TRUA", "TOI"]],
    // Tên dài để thử giao diện không tràn (khoảng 60 ký tự).
    ["Cháo thịt bằm bí đỏ cà rốt nấu nhừ kiểu truyền thống Hà Nội", "chao", ["TRUA", "TOI"]],
  ];
  await db.dish.createMany({
    data: STANDING.map(([name, category, standingMeals]) => ({ name, category, standingMeals, diets: dietsFor[category] ?? [] })),
  });
  // Món trong thực đơn ngày, lấy từ file thực đơn của viện.
  const known = new Map((await db.dish.findMany()).map((d) => [normalizeDishName(d.name), d.id]));
  // Giữ nguyên tên trong file thực đơn nguồn, gộp tên tương đương khi tạo danh mục.
  const aliases: Record<string, string> = {
    "Hoa quả/ Sữa chua": "Hoa quả (sữa chua)",
    "Canh mùng tơi nấu tôm": "Canh mồng tơi nấu tôm",
    "Thịt rang cháy cạnh": "Heo rang cháy cạnh",
    "Heo quay": "Thịt heo quay giòn bì",
    "Đậu nhồi thịt sốt cà": "Đậu nhồi thịt sốt cà chua",
    "Thịt heo xào nấm": "Thịt lợn xào nấm",
    "Đậu phụ sốt thịt": "Đậu hũ sốt thịt",
  };
  const dishId = async (name: string, meal: Meal) => {
    name = aliases[name] ?? name;
    const key = normalizeDishName(name);
    let id = known.get(key);
    if (!id) {
      const category = guessCategory(name, meal !== "SANG");
      id = (await db.dish.create({ data: { name, category, diets: dietsFor[category] ?? [] } })).id;
      known.set(key, id);
    }
    return id;
  };

  // Thực đơn đúng ngày như trong file của viện.
  const menu: { serviceDate: Date; meal: Meal; track: MenuTrack; dishId: number }[] = [];
  for (const [track, days] of Object.entries(SEED_MENU) as [MenuTrack, (typeof SEED_MENU)[MenuTrack]][]) {
    for (const [date, meals] of Object.entries(days)) {
      for (const [meal, names] of Object.entries(meals) as [Meal, string[]][]) {
        // Món mặc định buổi sáng không có cháo khác cháo thịt lợn; cháo khác chỉ có khi bếp tự đăng (Excel, Thực đơn tuần).
        for (const name of names.filter((n) => meal !== "SANG" || !/^cháo(?! thịt lợn$)/i.test(n))) menu.push({ serviceDate: toServiceDate(date), meal, track, dishId: await dishId(name, meal) });
      }
    }
  }
  const menuDates = [...new Set(menu.map((m) => m.serviceDate.toISOString().slice(0, 10)))].sort();
  const dishes = await db.dish.findMany();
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
      patients: true,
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
    // Thực đơn ở cữ An Nhiên cho Nội trú sản và Phòng sinh.
    const menuTrack: MenuTrack = ["Nội trú sản", "Phòng sinh"].includes(w.name) ? "O_CU" : "CHUNG";
    const dep = await db.department.create({ data: { name: w.name, floor: w.floor, menuTrack } });
    const list = w.rooms.flatMap(([codes, tier]) => codes.map((code) => ({ code, tier }))).sort((x, y) => x.code.localeCompare(y.code, "en", { numeric: true }));
    for (const r of list) {
      const room = await db.room.create({ data: { code: r.code, tier: r.tier, departmentId: dep.id, qrToken: randomBytes(24).toString("base64url") } });
      roomCount++;
      if (w.patients) occupied.push(room);
    }
  }

  // Bệnh nhân mock: 4 người mỗi khoa ở Nội trú nội, Nội trú ngoại, Nội trú sản (mỗi phòng 1 người), các phòng khác để trống.
  const diets = ["BT", "BT", "GM", "DTD", "MEM", "LONG", "BT", "GM"];
  const toFill = occupied.filter((r, i, all) => all.slice(0, i).filter((x) => x.departmentId === r.departmentId).length < 4);
  for (const [i, room] of toFill.entries()) {
    await db.admission.create({
      data: {
        roomId: room.id,
        label: `Bệnh nhân ${letterLabel(i)}`,
        // Dữ liệu giả: PID mock 9 số 100000001…, ngày sinh rải từ 1950 tới 2000.
        pid: String(100000000 + i + 1),
        // Họ tên giả (không phải người thật), ghép theo thứ tự.
        fullName: `${["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ"][i % 6]} ${i % 2 ? "Thị" : "Văn"} ${["An", "Bình", "Cúc", "Dũng", "Hà", "Lan", "Minh"][i % 7]}`,
        // Mã đặt món ban đầu là 4 số cuối PID, như khi điều dưỡng nhận bệnh nhân.
        verifyCode: String(i + 1).padStart(4, "0"),
        gender: i % 2 ? "NU" : "NAM",
        birthDate: new Date(Date.UTC(1950 + ((i * 7) % 51), (i * 5) % 12, 1 + ((i * 11) % 28))).toISOString().slice(0, 10),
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
  // Khoa phụ trách mock: điều dưỡng một khoa, PVP hai khoa đầu (màn Điều dưỡng, PVP mở sẵn khoa này).
  const firstDepts = (await db.department.findMany({ orderBy: { id: "asc" }, take: 2, select: { id: true } })).map((d) => d.id);
  const owns: Record<string, number[]> = { dieuduong: firstDepts.slice(0, 1), pvp: firstDepts };
  for (const s of staff) {
    const departmentIds = owns[s.username] ?? [];
    await db.staffUser.create({
      data: {
        ...s,
        passwordHash: hashPassword(seedPassword),
        ...(departmentIds.length ? { departments: { create: departmentIds.map((departmentId) => ({ departmentId })) } } : {}),
      },
    });
  }

  console.log(
    `Đã sinh mock: ${WARDS.length} khoa, ${roomCount} phòng, ${toFill.length} lượt nằm viện, ${dishes.length} món, ${menu.length} dòng thực đơn từ ${menuDates[0]} đến ${menuDates.at(-1)}, ${staff.length} tài khoản.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
