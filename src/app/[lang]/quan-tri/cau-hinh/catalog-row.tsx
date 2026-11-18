"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import { saveDietAction, saveTagAction, setCatalogActiveAction, setTagFamilyAction } from "../actions";
import { useExtracted } from "next-intl";

// Các dòng đang sửa dở trên trang (để hỏi lại khi rời trang).
const dirty = new Set<string>();
// Câu hỏi khi rời trang, theo ngôn ngữ đang chọn (dòng đầu tiên gắn vào).
let leaveText = (n: number) => `Còn ${n} dòng chưa lưu. Rời trang và bỏ các thay đổi này?`;

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.size) e.preventDefault();
}

/** Bấm sang màn khác trong ứng dụng khi còn dòng chưa lưu thì hỏi lại. */
function onClickCapture(e: MouseEvent) {
  if (!dirty.size) return;
  const a = (e.target as HTMLElement).closest("a[href]");
  if (!a || a.getAttribute("target") === "_blank") return;
  if (!window.confirm(leaveText(dirty.size))) {
    e.preventDefault();
    e.stopPropagation();
  } else dirty.clear();
}

/**
 * Một dòng chế độ ăn hoặc mục kiêng khem. Nút Lưu chỉ hiện khi dòng đã sửa, kèm chữ "Chưa lưu".
 * Không còn bệnh nhân nào dùng thì Ngừng dùng được (ẩn khỏi lựa chọn mới, giữ dữ liệu cũ, dùng lại được).
 */
export function CatalogRow({
  kind,
  code,
  value,
  inUse,
  active,
  badge,
  family,
}: {
  kind: "diet" | "tag";
  code: string;
  value: string;
  inUse: number;
  active: boolean;
  badge?: ReactNode;
  /** Mục kiêng: người nhà tự chọn được ở trang QR. */
  family?: boolean;
}) {
  const [text, setText] = useState(value);
  const t = useExtracted();
  const changed = text.trim() !== value;
  const key = `${kind}:${code}`;
  useEffect(() => {
    if (changed) dirty.add(key);
    else dirty.delete(key);
    return () => {
      dirty.delete(key);
    };
  }, [changed, key]);
  useEffect(() => {
    leaveText = (n) => t("Còn {n, plural, other {# dòng}} chưa lưu. Rời trang và bỏ các thay đổi này?", { n });
  }, [t]);
  useEffect(() => {
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClickCapture, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClickCapture, true);
    };
  }, []);
  const field = kind === "diet" ? "name" : "label";
  return (
    <div className={`flex flex-col gap-1.5 border-b border-line pb-2.5 ${active ? "" : "opacity-70"}`}>
      <ActionForm
        action={kind === "diet" ? saveDietAction : saveTagAction}
        className={`grid items-center gap-2.5 ${kind === "diet" ? "grid-cols-[minmax(0,140px)_minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_72px_auto]"}`}
      >
        <input type="hidden" name="code" value={code} />
        {kind === "diet" && (
          <span className="flex flex-col gap-0.5">
            {badge}
            <span className="meta num">
              {code} · {t("{n, number} BN", { n: inUse })}
            </span>
          </span>
        )}
        <span className="flex flex-col gap-1">
          <input
            name={field}
            required
            minLength={2}
            maxLength={40}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={kind === "diet" ? t("Tên chế độ {code}", { code }) : t("Tên mục kiêng {code}", { code })}
            className="inp inp-sm"
          />
          <FieldMessage name={field} />
        </span>
        {kind === "tag" && <span className="meta num text-right">{t("{n, number} BN", { n: inUse })}</span>}
        {changed ? (
          <span className="flex items-center gap-2">
            <span className="text-[13px] font-semibold whitespace-nowrap text-d-dtd">{t("Chưa lưu")}</span>
            <SubmitButton className="btn-sm" pendingText="…">
              {t("Lưu")}
            </SubmitButton>
          </span>
        ) : !active ? (
          <span className="pill pill-off">{t("Ngừng dùng")}</span>
        ) : (
          <span />
        )}
      </ActionForm>
      {!changed && (kind === "tag" || (active ? inUse === 0 : true)) && (
        <div className="flex flex-wrap items-center justify-end gap-2">
        {kind === "tag" && active && (
          <ActionForm action={setTagFamilyAction} notice="page" className="mr-auto">
            <input type="hidden" name="code" value={code} />
            <input type="hidden" name="value" value={family ? "0" : "1"} />
            <SubmitButton variant="secondary" className="btn-sm min-h-9" pendingText="…">
              {family ? `✓ ${t("Người nhà chọn được")}` : t("Chỉ điều dưỡng, PVP ghi")}
            </SubmitButton>
          </ActionForm>
        )}
        {(active ? inUse === 0 : true) && (
        <ActionForm action={setCatalogActiveAction} notice="page" className="flex justify-end">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="code" value={code} />
          <input type="hidden" name="active" value={active ? "0" : "1"} />
          <SubmitButton variant="secondary" className="btn-sm min-h-9" pendingText="…">
            {active ? t("Ngừng dùng") : t("Dùng lại")}
          </SubmitButton>
        </ActionForm>
        )}
        </div>
      )}
    </div>
  );
}
