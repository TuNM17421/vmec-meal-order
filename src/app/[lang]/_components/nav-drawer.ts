"use client";

import { useSyncExternalStore } from "react";

// Trạng thái mở ngăn kéo điều hướng trên điện thoại. Nút ☰ nằm ở thanh trên, ngăn kéo nằm ở thanh trái,
// hai component không chung cha nên dùng một store nhỏ thay cho context.
let open = false;
const subs = new Set<() => void>();

export function setDrawer(v: boolean) {
  open = v;
  subs.forEach((f) => f());
}

export function useDrawer(): boolean {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => open,
    () => false,
  );
}
