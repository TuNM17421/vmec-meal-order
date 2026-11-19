// Hiện gợi ý của AI cho một món: chip viền nét đứt kèm nhãn "AI gợi ý". Chỉ hiển thị, không lưu gì.

import { Icon } from "@/app/[lang]/_components/icons";
import { TRAIT_LABEL } from "@/server/traits";
import { CATEGORY_LABEL } from "./categories";

export function AiSuggestChips({
  category,
  traits,
  diets,
  unsure,
  dietName,
}: {
  category?: string | null;
  traits: string[];
  diets?: string[];
  unsure?: boolean;
  dietName?: Record<string, string>;
}) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
        <Icon name="sparkle" size={14} />
        AI gợi ý
      </span>
      {category && <span className="rounded-full border border-dashed border-muted/60 px-2 py-0.5 text-[13px] text-muted">{CATEGORY_LABEL[category] ?? category}</span>}
      {traits.length ? (
        traits.map((t) => (
          <span key={t} className="rounded-full border border-dashed border-primary/70 bg-primary-soft/40 px-2 py-0.5 text-[13px] font-semibold text-primary">
            {TRAIT_LABEL[t] ?? t}
          </span>
        ))
      ) : (
        <span className="rounded-full border border-dashed border-primary/70 px-2 py-0.5 text-[13px] text-primary">Không có thẻ</span>
      )}
      {!!diets?.length && dietName && <span className="text-[13px] text-muted">· hợp {diets.map((d) => dietName[d] ?? d).join(", ")}</span>}
      {unsure && (
        <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-d-dtd">
          <Icon name="warn" size={14} />
          không chắc
        </span>
      )}
    </span>
  );
}
