"use client";

import { useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Chấm đồng bộ ở thanh trên: xanh khi có mạng, đỏ khi mất kết nối (ST01). */
export function SyncStatus({ at }: { at: string }) {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  return (
    <span className={`sync ${online ? "" : "off"}`} role="status">
      {/* Màn hẹp chỉ để chấm xanh cho tên màn đủ chỗ; mất mạng thì luôn hiện chữ. */}
      {online ? <span className="sr-only sm:not-sr-only">Đã đồng bộ {at}</span> : "Ngoại tuyến · kiểm tra Wi-Fi"}
    </span>
  );
}
