"use client";

import { Seg } from "@/app/[lang]/_components/seg";
import { useLocale, useExtracted } from "next-intl";
import { useTransition } from "react";
import { setLocaleAction } from "@/app/[lang]/ngon-ngu/actions";
import { LOCALES, type Locale } from "@/i18n/locales";
import { Icon } from "./icons";

const NAME: Record<Locale, string> = { vi: "Tiếng Việt", en: "English" };
const SHORT: Record<Locale, string> = { vi: "VI", en: "EN" };

async function choose(l: Locale) {
  await setLocaleAction(l);
  // Đường dẫn không đổi (proxy chọn bản theo cookie): tải lại hẳn để mọi phần trên màn đổi ngôn ngữ.
  window.location.reload();
}

/** Dòng Ngôn ngữ trong menu tài khoản, cùng kiểu dòng Đổi mật khẩu: biểu tượng, chữ, công tắc VI | EN bên phải. */
export function LanguageMenu() {
  const t = useExtracted();
  return (
    <div className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-ink">
      <span className="shrink-0 text-primary">
        <Icon name="globe" size={22} />
      </span>
      {t("Ngôn ngữ")}
      <LanguageToggle className="ml-auto" small />
    </div>
  );
}

/** Nút gọn VI | EN cho trang của người bệnh, người nhà. */
export function LanguageToggle({ className = "", small }: { className?: string; small?: boolean }) {
  const t = useExtracted();
  const current = useLocale();
  const [pending, start] = useTransition();
  return (
    <Seg role="group" aria-label={t("Ngôn ngữ")} thumbClassName="bg-primary" className={`flex rounded-[10px] border-[1.5px] border-line bg-surface p-0.5 transition-opacity ${small && pending ? "opacity-50" : ""} ${className}`}>
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-label={NAME[l]}
          aria-pressed={l === current}
          disabled={pending}
          onClick={() => l !== current && start(() => choose(l))}
          className={`${small ? "min-h-9" : "min-h-10"} min-w-11 rounded-lg px-2 text-sm font-bold ${l === current ? "bg-primary text-white" : "text-muted"}`}
        >
          {SHORT[l]}
        </button>
      ))}
    </Seg>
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
