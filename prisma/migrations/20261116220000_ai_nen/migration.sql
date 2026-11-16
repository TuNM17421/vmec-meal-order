-- Nhật ký gọi AI: đếm số lần gọi và chi phí ước tính. Không lưu nội dung gửi đi hay nhận về.
CREATE TABLE "ai_call" (
    "id" SERIAL NOT NULL,
    "task" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ms" INTEGER NOT NULL DEFAULT 0,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_call_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ai_call_at_idx" ON "ai_call"("at");
