-- Đổi cách gọi "Mâm cơm" thành "Suất cơm" (tên món hệ thống và nhóm món). Mã nội bộ (mam_track, MAM) giữ nguyên.
UPDATE "dish" SET "name" = regexp_replace("name", '^Mâm cơm', 'Suất cơm') WHERE "name" LIKE 'Mâm cơm%';
UPDATE "dish" SET "category" = 'Suất cơm' WHERE "category" = 'Mâm cơm';
