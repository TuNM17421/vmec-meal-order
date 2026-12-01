// Giới hạn tốc độ trong bộ nhớ cho đăng nhập và nhập mã. App chạy một tiến trình (deploy/vmec-meal.service) nên không cần
// kho chung; khởi động lại thì đếm lại từ đầu. Chống dò từng tài khoản là việc của khóa trong DB, chỗ này chống dồn dập.

/** Cửa sổ cố định: mỗi khóa được `max` lần trong `windowMs`. */
export function createLimiter(max: number, windowMs: number, maxKeys = 10_000) {
  const hits = new Map<string, { n: number; until: number }>();
  return (key: string, now = Date.now()): boolean => {
    const h = hits.get(key);
    if (h && h.until > now) {
      if (h.n >= max) return false;
      h.n++;
      return true;
    }
    if (hits.size >= maxKeys) {
      for (const [k, v] of hits) if (v.until <= now) hits.delete(k);
      // Vẫn đầy: bỏ khóa cũ nhất, bộ nhớ không phình khi ai đó đổi địa chỉ liên tục.
      if (hits.size >= maxKeys) hits.delete(hits.keys().next().value!);
    }
    hits.delete(key);
    hits.set(key, { n: 1, until: now + windowMs });
    return true;
  };
}

/** Chạy tối đa `size` việc cùng lúc, tối đa `queue` việc chờ; quá thì trả null ngay. */
export function createGate(size: number, queue: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<{ value: T } | null> => {
    if (running >= size) {
      if (waiting.length >= queue) return null;
      // Người chạy xong chuyển thẳng chỗ cho người chờ (running không đổi), không ai chen ngang.
      await new Promise<void>((go) => waiting.push(go));
    } else running++;
    try {
      return { value: await job() };
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

// Cả bệnh viện có thể ra Internet bằng một địa chỉ, nên ngưỡng theo địa chỉ để rộng.
export const loginByIp = createLimiter(60, 60_000);
export const codeByIp = createLimiter(120, 60_000);
// Ngưỡng chung phòng khi địa chỉ bị giả (app mở thẳng trong mạng nội bộ, không qua Caddy).
export const loginOverall = createLimiter(300, 60_000);
export const codeOverall = createLimiter(1200, 60_000);

/**
 * Địa chỉ máy gọi: mục CUỐI của X-Forwarded-For, do máy chủ gần nhất (Caddy) ghi. Các mục trước do trình duyệt tự khai,
 * không tin được.
 */
export function clientIp(forwardedFor: string | null): string {
  return forwardedFor?.split(",").at(-1)?.trim().slice(0, 64) || "unknown";
}
