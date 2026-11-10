"use client";

import { Icon } from "./icons";
import { setDrawer } from "./nav-drawer";

/** Nút ☰ ở thanh trên, chỉ hiện trên điện thoại (dưới 768px), mở ngăn kéo điều hướng. */
export function NavToggle() {
  return (
    <button type="button" onClick={() => setDrawer(true)} aria-label="Mở menu điều hướng" className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-xl text-ink md:hidden">
      <Icon name="menu" />
    </button>
  );
}
