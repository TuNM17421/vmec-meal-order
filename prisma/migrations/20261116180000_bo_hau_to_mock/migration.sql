-- Bỏ hậu tố " (mock)" trong tên khoa, chế độ ăn, kiêng khem ngay trong dữ liệu,
-- để giao diện không phải tự cắt ở từng trang.
UPDATE "department" SET "name" = regexp_replace("name", '\s*\(mock\)$', '') WHERE "name" ~ '\(mock\)$';
UPDATE "diet_code" SET "name" = regexp_replace("name", '\s*\(mock\)$', '') WHERE "name" ~ '\(mock\)$';
UPDATE "restriction_tag" SET "label" = regexp_replace("label", '\s*\(mock\)$', '') WHERE "label" ~ '\(mock\)$';
