-- Briefing único de social e tráfego (tabela nova: o dua_app é o dono)
CREATE TABLE IF NOT EXISTS "Briefing" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "contactId" TEXT,
  "clientProfileId" TEXT,
  "contractId" TEXT,
  "token" TEXT NOT NULL,
  "services" JSONB NOT NULL,
  "answers" JSONB NOT NULL DEFAULT '{}',
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "linkSentAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Briefing_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Briefing_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Briefing_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Briefing_clientProfileId_fkey" FOREIGN KEY ("clientProfileId") REFERENCES "ClientProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Briefing_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "Briefing_token_key" ON "Briefing"("token");
CREATE INDEX IF NOT EXISTS "Briefing_tenantId_status_idx" ON "Briefing"("tenantId", "status");
CREATE INDEX IF NOT EXISTS "Briefing_contactId_idx" ON "Briefing"("contactId");
CREATE INDEX IF NOT EXISTS "Briefing_clientProfileId_idx" ON "Briefing"("clientProfileId");
CREATE INDEX IF NOT EXISTS "Briefing_contractId_idx" ON "Briefing"("contractId");
REVOKE ALL ON TABLE "Briefing" FROM anon, authenticated;
