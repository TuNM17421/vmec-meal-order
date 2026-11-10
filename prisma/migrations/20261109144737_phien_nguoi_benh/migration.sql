-- CreateTable
CREATE TABLE "patient_session" (
    "id" SERIAL NOT NULL,
    "token_hash" TEXT NOT NULL,
    "admission_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "patient_session_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "patient_session_token_hash_key" ON "patient_session"("token_hash");

-- CreateIndex
CREATE INDEX "patient_session_admission_id_idx" ON "patient_session"("admission_id");

-- AddForeignKey
ALTER TABLE "patient_session" ADD CONSTRAINT "patient_session_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "admission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
