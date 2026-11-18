"use client";

import { useEffect, useRef, useState } from "react";
import { ActionForm, SubmitButton } from "@/app/[lang]/_components/action-form";
import { Icon } from "@/app/[lang]/_components/icons";
import { createDishAction, updateDishAction } from "./actions";
import { CATEGORIES, categoryText } from "./categories";
import { TRAITS } from "@/server/traits";
import { useExtracted, useLocale } from "next-intl";
import { useMealText } from "@/app/[lang]/_components/meal-text";
import { tr } from "@/i18n/server-text";


export type DishFormValue = {
  id?: number;
  name: string;
  category: string;
  /** Món luôn có ở các bữa này (món mặc định buổi sáng, món gọi thay suất cơm trưa, tối). */
  standingMeals?: string[];
  diets: string[];
  /** Thẻ thành phần; null = bếp chưa gắn thẻ cho món. */
  traits?: string[] | null;
  photoSrc?: string | null;
};

/**
 * Form thêm hoặc sửa món (BEP04), dùng cả trong hộp thoại "Thêm món vào danh mục" ở bước kiểm tra file (BEP02).
 * Ảnh không bắt buộc: chụp từ máy tính bảng hoặc chọn file; máy chủ cắt khung 4:3.
 */
export function DishForm({
  value,
  diets,
  back,
  submitLabel,
  onSaved,
  note,
}: {
  value: DishFormValue;
  diets: { code: string; name: string }[];
  /** Lưu xong quay về trang này. */
  back?: string;
  submitLabel?: string;
  onSaved?: () => void;
  note?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const t = useExtracted();
  const locale = useLocale();
  const mt = useMealText();
  const [preview, setPreview] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);
  const shown = preview ?? (removed ? null : (value.photoSrc ?? null));
  const [nameError, setNameError] = useState<string | null>(null);
  const validate = (data: FormData) => {
    const name = String(data.get("name") ?? "").trim();
    const err = !name ? t("Chưa nhập tên món") : name.length < 2 ? t("Tên món cần ít nhất 2 chữ") : null;
    setNameError(err);
    if (err) document.getElementById("dish-name")?.focus();
    return !err;
  };
  const known = CATEGORIES.some(([c]) => c === value.category);

  function pick(capture: boolean) {
    const input = fileRef.current;
    if (!input) return;
    if (capture) input.setAttribute("capture", "environment");
    else input.removeAttribute("capture");
    input.click();
  }

  return (
    <ActionForm
      action={value.id ? updateDishAction : createDishAction}
      notice="page"
      onSuccess={onSaved}
      validate={validate}
      className="flex flex-1 flex-col gap-3.5"
    >
      {value.id && <input type="hidden" name="id" value={value.id} />}
      {back && <input type="hidden" name="back" value={back} />}
      {removed && <input type="hidden" name="removePhoto" value="1" />}
      {note && (
        <div className="note flex items-center gap-2 text-sm">
          <Icon name="file" size={20} />
          {note}
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold">
          {t("Ảnh món")} <span className="meta font-normal">· {t("không bắt buộc")}</span>
        </span>
        <div className="flex items-stretch gap-3">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element -- xem trước ảnh vừa chọn
            <img src={shown} alt={t("Ảnh món")} className="h-[120px] w-[160px] flex-none rounded-xl object-cover" />
          ) : (
            <span role="img" aria-label={t("Chưa có ảnh")} className="im-no flex h-[120px] w-[160px] flex-none items-center justify-center rounded-xl">
              <Icon name="camera" size={54} />
            </span>
          )}
          <div className="flex flex-1 flex-col gap-2">
            <button type="button" onClick={() => pick(true)} className="btn btn-ghost btn-sm min-h-12">
              {t("Chụp ảnh")}
            </button>
            <button type="button" onClick={() => pick(false)} className="btn btn-ghost btn-sm min-h-12">
              {t("Chọn từ máy")}
            </button>
            {shown && (
              <button
                type="button"
                onClick={() => {
                  if (fileRef.current) fileRef.current.value = "";
                  setPreview(null);
                  setRemoved(true);
                }}
                className="text-left text-sm font-semibold text-danger"
              >
                {t("Bỏ ảnh")}
              </button>
            )}
          </div>
        </div>
        <input
          ref={fileRef}
          type="file"
          name="photo"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            setPreview(f ? URL.createObjectURL(f) : null);
            if (f) setRemoved(false);
          }}
        />
        <span className="meta">{t("Khung 4:3, chụp từ trên xuống, nền sáng")}</span>
      </div>
      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        {t("Tên món")}
        <input
          id="dish-name"
          name="name"
          maxLength={80}
          defaultValue={value.name}
          onChange={() => nameError && setNameError(null)}
          aria-invalid={!!nameError}
          aria-describedby={nameError ? "dish-name-err" : undefined}
          className={`inp font-normal ${nameError ? "border-danger!" : ""}`}
        />
        {nameError && (
          <span id="dish-name-err" className="flex items-center gap-1.5 text-sm text-danger">
            <Icon name="warn" size={16} />
            {nameError}
          </span>
        )}
      </label>
      <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
        {t("Nhóm")}
        <select name="category" defaultValue={value.category || "com"} className="inp font-normal">
          {CATEGORIES.map(([c]) => (
            <option key={c} value={c}>
              {categoryText(locale, c)}
            </option>
          ))}
          {value.category && !known && <option value={value.category}>{value.category}</option>}
        </select>
      </label>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-[15px] font-semibold">{t("Luôn có ở bữa")}</legend>
        <div className="flex flex-wrap gap-2">
          {(["SANG", "TRUA", "TOI"] as const).map((m) => (
            <label key={m} className="chip min-h-11">
              <input type="checkbox" name="standingMeals" value={m} defaultChecked={value.standingMeals?.includes(m)} className="sr-only" />
              {mt.name(m)}
            </label>
          ))}
        </div>
        <span className="meta">{t("Không cần thêm vào thực đơn từng ngày. Trưa, tối là món gọi thay suất cơm, không tính thêm phí")}</span>
      </fieldset>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-[15px] font-semibold">{t("Hợp chế độ")}</legend>
        <div className="flex flex-wrap gap-2">
          {diets.map((d) => (
            <label key={d.code} className="chip min-h-11">
              <input type="checkbox" name="diets" value={d.code} defaultChecked={value.diets.includes(d.code)} className="sr-only" />
              {d.name}
            </label>
          ))}
        </div>
        <span className="meta">{t("Điều dưỡng thấy cảnh báo khi người bệnh chọn món không hợp chế độ")}</span>
      </fieldset>
      <TraitsField initial={value.traits ?? null} />
      <div className="mt-auto pt-2">
        <SubmitButton className="w-full">{submitLabel ?? (value.id ? t("Lưu món") : t("Thêm món"))}</SubmitButton>
      </div>
    </ActionForm>
  );
}

/**
 * Thẻ thành phần cần báo: điều dưỡng và người bệnh thấy cảnh báo khi món trùng mục kiêng đang bật.
 * Chưa bật thẻ nào và chưa bấm "Không có" thì món vẫn là chưa gắn thẻ (không gửi traitsField).
 */
function TraitsField({ initial }: { initial: string[] | null }) {
  const [on, setOn] = useState<string[]>(initial ?? []);
  const [none, setNone] = useState(initial !== null && initial.length === 0);
  const set = on.length > 0 || none;
  const tx = useExtracted();
  const locale = useLocale();
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-[15px] font-semibold">{tx("Thành phần cần báo")}</legend>
      {set && <input type="hidden" name="traitsField" value="1" />}
      <div className="flex flex-wrap gap-2">
        {TRAITS.map((t) => (
          <label key={t.code} className="chip min-h-11">
            <input
              type="checkbox"
              name="traits"
              value={t.code}
              checked={on.includes(t.code)}
              onChange={(e) => {
                setNone(false);
                setOn((s) => (e.target.checked ? [...s, t.code] : s.filter((x) => x !== t.code)));
              }}
              className="sr-only"
            />
            {tr(locale, t.label)}
          </label>
        ))}
        <label className="chip min-h-11">
          <input
            type="checkbox"
            checked={none}
            onChange={(e) => {
              setNone(e.target.checked);
              if (e.target.checked) setOn([]);
            }}
            className="sr-only"
          />
          {tx("Không có")}
        </label>
      </div>
      <span className="meta">
        {set ? tx("Món trùng mục kiêng của người bệnh sẽ viền đỏ kèm lý do") : tx("Chưa gắn thẻ: điều dưỡng phải hỏi lại kiêng khem khi người bệnh chọn món này")}
      </span>
    </fieldset>
  );
}
