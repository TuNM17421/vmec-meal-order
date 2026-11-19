"use client";

import { useSyncExternalStore } from "react";
import { useExtracted } from "next-intl";
import { Icon } from "./icons";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Có mạng hay không (máy chủ luôn coi là có). */
export function useOnline() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

/**
 * Trạng thái đồng bộ ở thanh trên (ST01). `at` là giờ máy chủ dựng trang, nên chỉ đổi khi dữ liệu thật sự tải lại.
 * Mất mạng: đổi hẳn biểu tượng (không chỉ đổi màu chấm) và ghi dữ liệu đang xem là của lúc nào.
 */
export function SyncStatus({ at }: { at: string }) {
  const t = useExtracted();
  const online = useOnline();
  if (!online)
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-danger" role="status">
        <Icon name="wifiOff" size={20} />
        <span className="hidden whitespace-nowrap sm:inline">
          {t("Mất mạng")}<span className="hidden min-[1000px]:inline"> · {t("dữ liệu lúc")}</span> {at}
        </span>
      </span>
    );
  return (
    <span className="sync" role="status">
      {/* Rộng: "Đã đồng bộ 12:15". Dưới 1000px: chấm và giờ. Điện thoại: chỉ chấm, để tên màn đủ chỗ. */}
      <span className="sr-only whitespace-nowrap sm:not-sr-only">
        <span className="sr-only min-[1000px]:not-sr-only">{t("Đã đồng bộ")} </span>
        {at}
      </span>
    </span>
  );
}

/** Băng ngang toàn chiều rộng ngay dưới thanh trên khi mất mạng. */
export function OfflineBanner() {
  const t = useExtracted();
  const online = useOnline();
  if (online) return null;
  return (
    <div role="alert" className="flex flex-none items-center gap-2.5 bg-danger px-5 py-2.5 text-[15px] font-semibold text-white print:hidden">
      <Icon name="wifiOff" size={22} />
      <span>{t("Mất kết nối mạng. Màn đang hiện dữ liệu cũ; nút Lưu sẽ chờ có mạng. Kiểm tra Wi-Fi của máy.")}</span>
    </div>
  );
}
