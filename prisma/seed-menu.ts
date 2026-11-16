// Thực đơn theo file thực đơn của viện, đúng ngày trong file (16/11 đến 22/11/2026). Chỉ tên món.
// Sinh từ file Excel bằng parseMenuWorkbook; bếp đăng các tuần sau qua màn Đăng từ Excel.

export const SEED_MENU: Record<"CHUNG" | "O_CU", Record<string, Partial<Record<"SANG" | "TRUA" | "TOI", string[]>>>> = {
  O_CU: {
    "2026-11-16": {
      SANG: ["Cháo sườn", "Phở bò"],
      TRUA: ["Thịt heo quay giòn bì", "Cá hồi sốt nấm", "Lặc lè luộc", "Canh rau ngót nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả/ Sữa chua"],
      TOI: ["Gà hấp muối xả", "Bò xào", "Canh bí đỏ sườn heo", "Rau lang luộc", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-17": {
      SANG: ["Bún tôm", "Cháo thịt bằm"],
      TRUA: ["Sườn hầm củ sen", "Trứng hấp vân", "Cà rốt, bí xanh, củ cải trắng luộc", "Canh mồng tơi nấu tôm", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Heo rang cháy cạnh", "Tôm rim tiêu", "Rau củ luộc kho quẹt", "Canh bí xanh nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-18": {
      SANG: ["Xôi xéo Hà Nội", "Phở gà"],
      TRUA: ["Gà nướng mật ong", "Đậu nhồi thịt sốt cà chua", "Rau luộc theo mùa", "Canh khoai tây cà rốt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Bò bít tết", "Thịt lợn kho trứng cút", "Củ quả luộc muối vừng", "Canh rau ngót nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-19": {
      SANG: ["Bún bò nấu chua", "Ngũ cốc + sữa nóng"],
      TRUA: ["Chả cá Lã Vọng", "Thịt lợn xào nấm", "Củ dền luộc", "Canh bí xanh nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Sườn sốt me", "Tôm rang gừng", "Rau luộc theo mùa", "Canh mùng tơi nấu tôm", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-20": {
      SANG: ["Bún cá", "Mỳ Ý sốt bò bằm"],
      TRUA: ["Vịt luộc gừng", "Bò kho nghệ", "Rau xanh luộc", "Canh mồng tơi nấu ngao", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Chân giò hầm nấm", "Trứng đúc thịt", "Củ quả luộc", "Canh ngao chua nhẹ", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-21": {
      SANG: ["Phở bò", "Cháo chim câu"],
      TRUA: ["Tôm sú hấp tươi", "Đậu hũ sốt thịt", "Salad nấm", "Canh đậu non rong biển", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Cá vược chiên sốt hoa quả", "Thịt rang cháy cạnh", "Rau dền luộc", "Canh khoai tây cà rốt nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-22": {
      SANG: ["Súp gà ăn kèm bánh bao chay", "Khoai, ngô nếp hấp + Sữa chua"],
      TRUA: ["Gà nướng mật ong", "Sườn rim tiêu", "Rau lang luộc", "Canh bí xanh nấu tôm", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Bò sốt vang", "Tôm viên sốt nấm", "Lặc lè luộc", "Canh mồng tơi nấu tôm", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
  },
  CHUNG: {
    "2026-11-16": {
      SANG: ["Cháo sườn", "Phở bò"],
      TRUA: ["Heo quay", "Cá quả hấp xì dầu", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Tôm viên sốt nấm", "Gà hấp muối xả", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-17": {
      SANG: ["Bún tôm", "Cháo thịt bằm"],
      TRUA: ["Bò xào rau củ", "Trứng hấp thịt", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Cá hồi sốt tiêu", "Heo rang cháy cạnh", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-18": {
      SANG: ["Xôi xéo Hà Nội", "Phở gà"],
      TRUA: ["Gà nướng", "Đậu nhồi thịt sốt cà", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Heo kho trứng", "Tôm xào rau củ", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-19": {
      SANG: ["Bún bò nấu chua", "Ngũ cốc + sữa nóng"],
      TRUA: ["Cá quả chiên sốt cà chua", "Thịt heo xào nấm", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Sườn chua ngọt", "Chả cá xào thập cẩm", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-20": {
      SANG: ["Bún cá", "Mỳ Ý sốt bò bằm"],
      TRUA: ["Vịt luộc gừng", "Thịt viên sốt cà", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Chân giò om nấm", "Trứng đúc thịt", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-21": {
      SANG: ["Phở bò", "Cháo chim câu"],
      TRUA: ["Cá quả nướng riềng", "Đậu phụ sốt thịt", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Mực xào thập cẩm", "Thịt rang cháy cạnh", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
    "2026-11-22": {
      SANG: ["Súp gà ăn kèm bánh bao chay", "Khoai, ngô nếp hấp + Sữa chua"],
      TRUA: ["Gà nướng mật ong", "Giò lụa", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
      TOI: ["Bò sốt vang", "Trứng cuộn thịt", "Rau củ quả luộc (theo mùa)", "Canh rau nấu thịt", "Cơm trắng/gạo lứt", "Hoa quả (sữa chua)"],
    },
  },
};
