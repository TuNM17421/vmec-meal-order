"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ActionForm, FieldMessage, SubmitButton } from "@/app/[lang]/_components/action-form";
import { saveDietAction, saveTagAction, setCatalogActiveAction } from "../actions";

// Các dòng đang sửa dở trên trang (để hỏi lại khi rời trang).
const dirty = new Set<string>();

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.size) e.preventDefault();
}

/** Bấm sang màn khác trong ứng dụng khi còn dòng chưa lưu thì hỏi lại. */
function onClickCapture(e: MouseEvent) {
  if (!dirty.size) return;
  const a = (e.target as HTMLElement).closest("a[href]");
  if (!a || a.getAttribute("target") === "_blank") return;
  if (!window.confirm(`Còn ${dirty.size} dòng chưa lưu. Rời trang và bỏ các thay đổi này?`)) {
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
}: {
  kind: "diet" | "tag";
  code: string;
  value: string;
  inUse: number;
  active: boolean;
  badge?: ReactNode;
}) {
  const [text, setText] = useState(value);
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
              {code} · {inUse} BN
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
            aria-label={kind === "diet" ? `Tên chế độ ${code}` : `Tên mục kiêng ${code}`}
            className="inp inp-sm"
          />
          <FieldMessage name={field} />
        </span>
        {kind === "tag" && <span className="meta num text-right">{inUse} BN</span>}
        {changed ? (
          <span className="flex items-center gap-2">
            <span className="text-[13px] font-semibold whitespace-nowrap text-d-dtd">Chưa lưu</span>
            <SubmitButton className="btn-sm" pendingText="…">
              Lưu
            </SubmitButton>
          </span>
        ) : !active ? (
          <span className="pill pill-off">Ngừng dùng</span>
        ) : (
          <span />
        )}
      </ActionForm>
      {!changed && (active ? inUse === 0 : true) && (
        <ActionForm action={setCatalogActiveAction} notice="page" className="flex justify-end">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="code" value={code} />
          <input type="hidden" name="active" value={active ? "0" : "1"} />
          <SubmitButton variant="secondary" className="btn-sm min-h-9" pendingText="…">
            {active ? "Ngừng dùng" : "Dùng lại"}
          </SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
