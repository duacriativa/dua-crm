-- Fila do Financeiro com régua de cobrança em modo de aprovação (21/12/2026).
-- Idempotente, espelhado em PrismaService.ensureSchema (o deploy não roda migrate).

-- Lançamento guarda o que o aviso precisa: link da fatura, tipo de cobrança,
-- cliente do Asaas e como foi pago (Pix, dinheiro, boleto…).
ALTER TABLE "FinancialEntry" ADD COLUMN IF NOT EXISTS "asaasCustomerId" TEXT;
ALTER TABLE "FinancialEntry" ADD COLUMN IF NOT EXISTS "invoiceUrl" TEXT;
ALTER TABLE "FinancialEntry" ADD COLUMN IF NOT EXISTS "billingType" TEXT;
ALTER TABLE "FinancialEntry" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT;

-- Contrato: pausa da régua e marca de cliente inativo (sem apagar histórico).
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "billingPaused" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "billingPauseReason" TEXT;
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "billingPausedAt" TIMESTAMP(3);
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "inactiveAt" TIMESTAMP(3);
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "inactiveReason" TEXT;

-- Avisos da régua: uma mensagem por cliente e vencimento, aprovação manual.
CREATE TABLE IF NOT EXISTS "BillingNotice" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "clientKey" TEXT NOT NULL,
  "contactId" TEXT,
  "contractIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "entryIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "stage" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
  "scheduledFor" TIMESTAMP(3) NOT NULL,
  "dueDate" TIMESTAMP(3) NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL,
  "templateName" TEXT,
  "messagePreview" TEXT NOT NULL,
  "recipientName" TEXT,
  "phone" TEXT,
  "approvedAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "repliedAt" TIMESTAMP(3),
  "pausedReason" TEXT,
  "conversationId" TEXT,
  "lastError" TEXT,
  "dedupeKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BillingNotice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BillingNotice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BillingNotice_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "BillingNotice_tenantId_dedupeKey_key" ON "BillingNotice"("tenantId", "dedupeKey");
CREATE INDEX IF NOT EXISTS "BillingNotice_tenantId_status_scheduledFor_idx" ON "BillingNotice"("tenantId", "status", "scheduledFor");
CREATE INDEX IF NOT EXISTS "BillingNotice_tenantId_clientKey_idx" ON "BillingNotice"("tenantId", "clientKey");
CREATE INDEX IF NOT EXISTS "BillingNotice_contactId_idx" ON "BillingNotice"("contactId");
REVOKE ALL ON TABLE "BillingNotice" FROM anon, authenticated;

-- Dia de vencimento combinado do contrato (fevereiro: último dia, março retoma)
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "dueDay" INTEGER;

-- Assinatura (prazo, renovação) e reajuste anual do contrato
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "termMonths" INTEGER NOT NULL DEFAULT 6;
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "autoRenew" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "renewalAt" TIMESTAMP(3);
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "nextAdjustmentAt" TIMESTAMP(3);
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "adjustmentIndex" TEXT NOT NULL DEFAULT 'IPCA';
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "adjustmentFloorPercent" DOUBLE PRECISION;
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "lastAdjustmentAt" TIMESTAMP(3);
ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "listValue" DOUBLE PRECISION;
