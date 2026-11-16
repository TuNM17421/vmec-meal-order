-- Tóm tắt phản hồi thu khay theo tuần do AI viết (đã qua kiểm tra số liệu). Mỗi tuần một dòng, "Tạo lại" thì ghi đè.
CREATE TABLE "weekly_summary" (
    "monday" DATE NOT NULL,
    "content" JSONB NOT NULL,
    "model" TEXT NOT NULL,
    "dropped" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "weekly_summary_pkey" PRIMARY KEY ("monday")
);
