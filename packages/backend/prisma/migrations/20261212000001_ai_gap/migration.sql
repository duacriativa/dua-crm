-- Perguntas que a IA não soube responder
CREATE TABLE IF NOT EXISTS "AiGap" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "conversationId" TEXT,
    "contactName" TEXT,
    "question" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "knowledgeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "AiGap_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AiGap_tenantId_status_createdAt_idx" ON "AiGap"("tenantId", "status", "createdAt");
