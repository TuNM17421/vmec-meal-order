-- Gợi ý của AI cho món (nhóm, thẻ thành phần, chế độ ăn hợp). Chỉ là gợi ý: bếp duyệt mới chép sang category, traits, diets.
ALTER TABLE "dish" ADD COLUMN "category_suggested" TEXT;
ALTER TABLE "dish" ADD COLUMN "traits_suggested" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "dish" ADD COLUMN "diets_suggested" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "dish" ADD COLUMN "suggest_unsure" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "dish" ADD COLUMN "traits_suggested_at" TIMESTAMP(3);
