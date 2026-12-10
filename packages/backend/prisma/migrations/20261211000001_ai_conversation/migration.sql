-- IA respondendo sozinha numa conversa
CREATE TABLE IF NOT EXISTS "AiConversation" (
    "conversationId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "replies" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stoppedAt" TIMESTAMP(3),
    "stopReason" TEXT,
    "lastReplyAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AiConversation_pkey" PRIMARY KEY ("conversationId")
);
CREATE INDEX IF NOT EXISTS "AiConversation_tenantId_active_idx" ON "AiConversation"("tenantId", "active");
