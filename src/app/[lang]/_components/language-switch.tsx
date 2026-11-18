"use client";

import { useLocale, useExtracted } from "next-intl";
import { useTransition } from "react";
import { setLocaleAction } from "@/app/[lang]/ngon-ngu/actions";
import { LOCALES, type Locale } from "@/i18n/locales";

const NAME: Record<Locale, string> = { vi: "Tiếng Việt", en: "English" };
const SHORT: Record<Locale, string> = { vi: "VI", en: "EN" };

async function choose(l: Locale) {
  await setLocaleAction(l);
  // Đường dẫn không đổi (proxy chọn bản theo cookie): tải lại hẳn để mọi phần trên màn đổi ngôn ngữ.
  window.location.reload();
}

/** Chọn ngôn ngữ trong menu tài khoản: hai nút Tiếng Việt, English. */
export function LanguageMenu() {
  const t = useExtracted();
  const current = useLocale();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label={t("Ngôn ngữ")} className="flex items-center gap-2 px-3 py-1.5">
      <span className="meta flex-1">{t("Ngôn ngữ")}</span>
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === current}
          disabled={pending}
          onClick={() => l !== current && start(() => choose(l))}
          className={`min-h-10 rounded-lg border-[1.5px] px-2.5 text-sm font-semibold ${
            l === current ? "border-primary bg-primary-soft text-primary-hover" : "border-line text-ink hover:bg-soft"
          }`}
        >
          {NAME[l]}
        </button>
      ))}
    </div>
  );
}

/** Nút gọn VI | EN cho trang của người bệnh, người nhà. */
export function LanguageToggle({ className = "" }: { className?: string }) {
  const t = useExtracted();
  const current = useLocale();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label={t("Ngôn ngữ")} className={`flex rounded-[10px] border-[1.5px] border-line bg-surface p-0.5 ${className}`}>
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-label={NAME[l]}
          aria-pressed={l === current}
          disabled={pending}
          onClick={() => l !== current && start(() => choose(l))}
          className={`min-h-10 min-w-11 rounded-lg px-2 text-sm font-bold ${l === current ? "bg-primary text-white" : "text-muted"}`}
        >
          {SHORT[l]}
        </button>
      ))}
    </div>
  );
}

/** Một nút đổi sang ngôn ngữ còn lại (ghi "EN" khi đang tiếng Việt), vừa ô 48px ở thanh trên trang người nhà. */
export function LanguageFlip() {
  const t = useExtracted();
  const current = useLocale();
  const [pending, start] = useTransition();
  const next: Locale = current === "en" ? "vi" : "en";
  return (
    <button
      type="button"
      lang={next}
      disabled={pending}
      aria-label={t("Đổi ngôn ngữ: {name}", { name: NAME[next] })}
      onClick={() => start(() => choose(next))}
      className="flex size-12 items-center justify-center rounded-xl text-sm font-bold text-primary"
    >
      <span className="rounded-md border-[1.5px] border-current px-1.5 py-0.5">{SHORT[next]}</span>
    </button>
  );
}
