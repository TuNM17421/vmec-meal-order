"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { usePath } from "@/app/[lang]/_components/use-path";
import { useExtracted } from "next-intl";
import { Icon } from "./icons";

/** Hỏi máy chủ mỗi 4 giây: một truy vấn rất nhẹ, chỉ trả một con số. */
const EVERY_MS = 4000;

const SAVED_EVENT = "live:saved";

/**
 * Gọi sau khi lưu xong bằng action gọi thẳng (không qua submit của form): hết "nhập dở", nên thay đổi
 * của máy khác sau đó lại tự tải lại, không hiện thông báo.
 */
export function markLiveSaved() {
  window.dispatchEvent(new Event(SAVED_EVENT));
}

/**
 * Tự tải lại dữ liệu khi máy khác vừa đổi (người nhà đổi món, điều dưỡng nhận bệnh nhân, bếp đổi thực đơn).
 * src trả về {v}: id thay đổi mới nhất trong phạm vi màn đang xem (xem server/live.ts). v đổi thì router.refresh().
 *
 * Đang nhập dở (gõ, chọn, bấm chọn món) thì không tự tải lại, để không đổi dữ liệu dưới tay người dùng
 * (lưu lúc đó vẫn bị chặn đúng cách nếu phiếu đã bị người khác đổi). Thay vào đó hiện nút "Tải lại" nhỏ.
 * Hết "nhập dở" khi form được gửi, khi lưu xong (markLiveSaved) hoặc khi chuyển màn.
 * Thay đổi do chính máy này lưu không làm đổi v (máy chủ bỏ qua theo mã máy), nên không báo cho chính mình.
 */
export function LiveRefresh({ src }: { src: string }) {
  const router = useRouter();
  const path = usePath();
  const query = useSearchParams().toString();
  const seen = useRef<string | null>(null);
  const dirty = useRef(false);
  const t = useExtracted();
  const [pending, setPending] = useState(false);

  // Chuyển màn (đổi đường dẫn hoặc tham số) là dữ liệu mới, không còn nhập dở.
  useEffect(() => {
    dirty.current = false;
  }, [path, query]);

  useEffect(() => {
    const mark = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (!el?.closest || el.closest("[data-live-ignore]")) return;
      if (e.type === "click") {
        // Nút chọn (chip, mức ăn, món) giữ lựa chọn trong bộ nhớ trang, chưa lưu: coi như đang nhập dở.
        if (el.closest('[aria-pressed], [role="radio"], [role="checkbox"]')) dirty.current = true;
        return;
      }
      if (el.closest("form, [data-live-form]")) dirty.current = true;
    };
    const submitted = () => {
      dirty.current = false;
    };
    document.addEventListener("input", mark, true);
    document.addEventListener("change", mark, true);
    document.addEventListener("click", mark, true);
    document.addEventListener("submit", submitted, true);
    window.addEventListener(SAVED_EVENT, submitted);
    return () => {
      window.removeEventListener(SAVED_EVENT, submitted);
      document.removeEventListener("input", mark, true);
      document.removeEventListener("change", mark, true);
      document.removeEventListener("click", mark, true);
      document.removeEventListener("submit", submitted, true);
    };
  }, []);

  useEffect(() => {
    let stop = false;
    let busy = false;
    const check = async () => {
      if (busy || stop || document.visibilityState !== "visible" || !navigator.onLine) return;
      busy = true;
      try {
        const res = await fetch(src, { cache: "no-store" });
        if (res.status === 401) {
          // Vừa hết phiên (đang xem được thì bị từ chối): tải lại một lần để trang tự đưa về màn đăng nhập hoặc nhập mã.
          // Chưa đăng nhập thì cứ hỏi tiếp, vào được là theo dõi ngay.
          if (seen.current !== null) {
            seen.current = null;
            router.refresh();
          }
          return;
        }
        if (!res.ok) return;
        const { v } = (await res.json()) as { v: string };
        if (seen.current === null) seen.current = v;
        else if (v !== seen.current) {
          seen.current = v;
          if (dirty.current) setPending(true);
          else router.refresh();
        }
      } catch {
        // Mất mạng giữa chừng: lần sau hỏi lại.
      } finally {
        busy = false;
      }
    };
    void check();
    const t = setInterval(check, EVERY_MS);
    const wake = () => void check();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("focus", wake);
    };
  }, [src, router]);

  if (!pending) return null;
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-20 z-30 flex justify-center px-4 print:hidden" data-live-ignore>
      <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-line bg-surface py-1.5 pr-1.5 pl-4 text-[15px] shadow-[0_8px_24px_rgb(28_42_56/0.18)]">
        <Icon name="refresh" size={20} className="text-primary" />
        <span>{t("Có thay đổi mới từ máy khác")}</span>
        <button
          type="button"
          className="btn btn-pri btn-sm min-h-10 rounded-full px-4"
          onClick={() => {
            dirty.current = false;
            setPending(false);
            router.refresh();
          }}
        >
          {t("Tải lại")}
        </button>
        <button type="button" aria-label={t("Để sau")} className="grid size-10 place-items-center rounded-full text-muted" onClick={() => setPending(false)}>
          <Icon name="close" size={20} />
        </button>
      </div>
    </div>
  );
}
