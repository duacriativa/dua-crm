import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

function buildDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL ?? '';
  if (!raw) return raw;
  // pgBouncer (Supabase pooler) requer connection_limit=1 para Prisma não esgotar o pool
  if (raw.includes('pgbouncer') && !raw.includes('connection_limit')) {
    return raw + (raw.includes('?') ? '&' : '?') + 'connection_limit=1';
  }
  // Pooler do Supabase em modo sessão aceita só 15 clientes. Sem limite, o Prisma abre
  // (CPUs × 2 + 1) e o excedente volta "max clients reached" → 500 (ex.: o dashboard, que
  // faz ~13 consultas em paralelo). 6 deixa folga para o deploy, quando a instância velha e a nova convivem.
  if (!raw.includes('connection_limit')) {
    return raw + (raw.includes('?') ? '&' : '?') + 'connection_limit=6&pool_timeout=20';
  }
  return raw;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const url = buildDatabaseUrl();
    super({ datasources: { db: { url } } });

    const host = (process.env.DATABASE_URL ?? '').split('@')[1]?.split('/')[0] ?? 'DATABASE_URL_MISSING';
    this.logger.log(`DATABASE_URL host=${host}`);
  }

  async onModuleInit() {
    this.logger.log('Conectando ao banco...');
    try {
      await this.$connect();
      await this.$queryRaw`SELECT 1 AS ok`;
      this.logger.log('Banco OK ✓');
      await this.ensureSchema();
    } catch (e: any) {
      // NÃO relança — deixa o app subir mesmo com DB inacessível.
      // O health endpoint retorna 503/degraded e os endpoints que usam DB
      // retornam 500 com mensagem clara. Isso é melhor do que o processo morrer
      // e Railway mostrar "Application failed to respond" para TODOS os requests.
      this.logger.error(`BANCO INACESSÍVEL na inicialização: ${e.message}`);
    }
  }

  /**
   * O deploy (Dockerfile) não roda `prisma migrate deploy`. Alterações novas de
   * schema entram aqui, idempotentes (IF NOT EXISTS), espelhando prisma/migrations.
   */
  private async ensureSchema() {
    const statements = [
      // 20261018000001_add_media_id_to_message
      `ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "mediaId" TEXT`,
      // 20261018000002_add_push_subscriptions
      `CREATE TABLE IF NOT EXISTS "PushSubscription" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "userId" TEXT NOT NULL,
        "endpoint" TEXT NOT NULL,
        "p256dh" TEXT NOT NULL,
        "auth" TEXT NOT NULL,
        "userAgent" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint")`,
      `CREATE INDEX IF NOT EXISTS "PushSubscription_tenantId_idx" ON "PushSubscription"("tenantId")`,
      `CREATE TABLE IF NOT EXISTS "AppSetting" (
        "key" TEXT NOT NULL,
        "value" TEXT NOT NULL,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
      )`,
      // 20261023000001_add_deal_outcome_and_ad_origin
      `DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns WHERE table_name = 'PipelineStage' AND column_name = 'kind'
        ) THEN
          ALTER TABLE "PipelineStage" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'OPEN';
          UPDATE "PipelineStage" SET "kind" = 'WON' WHERE "name" ILIKE 'fechad%' OR "name" ILIKE 'ganh%';
          UPDATE "PipelineStage" SET "kind" = 'LOST' WHERE "name" ILIKE 'perd%';
        END IF;
      END $$`,
      `ALTER TABLE "PipelineLead" ADD COLUMN IF NOT EXISTS "wonAt" TIMESTAMP(3)`,
      `ALTER TABLE "PipelineLead" ADD COLUMN IF NOT EXISTS "lostAt" TIMESTAMP(3)`,
      `ALTER TABLE "PipelineLead" ADD COLUMN IF NOT EXISTS "lostReason" TEXT`,
      `UPDATE "PipelineLead" l SET "wonAt" = l."updatedAt"
        FROM "PipelineStage" s WHERE s."id" = l."stageId" AND s."kind" = 'WON' AND l."wonAt" IS NULL`,
      `UPDATE "PipelineLead" l SET "lostAt" = l."updatedAt"
        FROM "PipelineStage" s WHERE s."id" = l."stageId" AND s."kind" = 'LOST' AND l."lostAt" IS NULL`,
      `ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "leadOrigin" TEXT`,
      `ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "adId" TEXT`,
      `ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "adHeadline" TEXT`,
      `ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "adSourceUrl" TEXT`,
      `ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "adCtwaClid" TEXT`,
      `ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "adReferredAt" TIMESTAMP(3)`,
      // 20261023000002_add_user_signatures
      `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "signatures" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`,
      `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "signature" TEXT`,
      // 20261023000003_add_automation_runs
      `ALTER TYPE "AutomationTrigger" ADD VALUE IF NOT EXISTS 'LEAD_FORM_SUBMITTED'`,
      `ALTER TYPE "AutomationTrigger" ADD VALUE IF NOT EXISTS 'LEAD_STAGE_ENTERED'`,
      `ALTER TYPE "AutomationTrigger" ADD VALUE IF NOT EXISTS 'WHATSAPP_FIRST_MESSAGE'`,
      `ALTER TABLE "Automation" ADD COLUMN IF NOT EXISTS "description" TEXT`,
      `CREATE TABLE IF NOT EXISTS "AutomationRun" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "automationId" TEXT NOT NULL,
        "contactId" TEXT NOT NULL,
        "conversationId" TEXT,
        "status" TEXT NOT NULL DEFAULT 'RUNNING',
        "stepIndex" INTEGER NOT NULL DEFAULT 0,
        "nextRunAt" TIMESTAMP(3),
        "sentCount" INTEGER NOT NULL DEFAULT 0,
        "isTest" BOOLEAN NOT NULL DEFAULT false,
        "repliedAt" TIMESTAMP(3),
        "lastError" TEXT,
        "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "finishedAt" TIMESTAMP(3),
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "AutomationRun_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "AutomationRun_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "Automation"("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS "AutomationRun_status_nextRunAt_idx" ON "AutomationRun"("status", "nextRunAt")`,
      `CREATE INDEX IF NOT EXISTS "AutomationRun_automationId_idx" ON "AutomationRun"("automationId")`,
      `CREATE INDEX IF NOT EXISTS "AutomationRun_contactId_status_idx" ON "AutomationRun"("contactId", "status")`,
      // 20261024000006_add_instagram_diagnosis
      `CREATE TABLE IF NOT EXISTS "InstagramDiagnosis" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "contactId" TEXT NOT NULL,
        "token" TEXT NOT NULL,
        "instagramHandle" TEXT NOT NULL,
        "score" INTEGER,
        "content" JSONB NOT NULL,
        "viewCount" INTEGER NOT NULL DEFAULT 0,
        "firstViewedAt" TIMESTAMP(3),
        "lastViewedAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "InstagramDiagnosis_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "InstagramDiagnosis_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT "InstagramDiagnosis_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "InstagramDiagnosis_token_key" ON "InstagramDiagnosis"("token")`,
      `CREATE INDEX IF NOT EXISTS "InstagramDiagnosis_contactId_createdAt_idx" ON "InstagramDiagnosis"("contactId", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "InstagramDiagnosis_tenantId_idx" ON "InstagramDiagnosis"("tenantId")`,
      // 20261024000003_add_meeting_automations (tabela/enum do postgres: aplicado pelo Supabase; aqui só não quebra)
      `ALTER TYPE "AutomationTrigger" ADD VALUE IF NOT EXISTS 'MEETING_SCHEDULED'`,
      `ALTER TABLE "AutomationRun" ADD COLUMN IF NOT EXISTS "meetingId" TEXT`,
      `CREATE INDEX IF NOT EXISTS "AutomationRun_meetingId_idx" ON "AutomationRun"("meetingId")`,
      // 20261024000002_add_scheduling (o ALTER TYPE precisa do dono do enum: aplicado pelo Supabase)
      `ALTER TYPE "IntegrationType" ADD VALUE IF NOT EXISTS 'GOOGLE'`,
      `CREATE TABLE IF NOT EXISTS "BookingPage" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "slug" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "description" TEXT,
        "durationMin" INTEGER NOT NULL DEFAULT 45,
        "bufferAfterMin" INTEGER NOT NULL DEFAULT 15,
        "slotStepMin" INTEGER NOT NULL DEFAULT 60,
        "minNoticeMin" INTEGER NOT NULL DEFAULT 240,
        "maxDaysAhead" INTEGER NOT NULL DEFAULT 30,
        "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
        "weeklyHours" JSONB NOT NULL,
        "dateOverrides" JSONB NOT NULL DEFAULT '{}',
        "active" BOOLEAN NOT NULL DEFAULT true,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "BookingPage_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "BookingPage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "BookingPage_slug_key" ON "BookingPage"("slug")`,
      `CREATE INDEX IF NOT EXISTS "BookingPage_tenantId_idx" ON "BookingPage"("tenantId")`,
      `CREATE TABLE IF NOT EXISTS "Meeting" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "bookingPageId" TEXT,
        "contactId" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "startAt" TIMESTAMP(3) NOT NULL,
        "endAt" TIMESTAMP(3) NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
        "name" TEXT NOT NULL,
        "email" TEXT NOT NULL,
        "phone" TEXT,
        "notes" TEXT,
        "meetLink" TEXT,
        "googleEventId" TEXT,
        "manageToken" TEXT NOT NULL,
        "rescheduleCount" INTEGER NOT NULL DEFAULT 0,
        "cancelledAt" TIMESTAMP(3),
        "cancelledBy" TEXT,
        "cancelReason" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "Meeting_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT "Meeting_bookingPageId_fkey" FOREIGN KEY ("bookingPageId") REFERENCES "BookingPage"("id") ON DELETE SET NULL ON UPDATE CASCADE,
        CONSTRAINT "Meeting_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "Meeting_manageToken_key" ON "Meeting"("manageToken")`,
      `CREATE INDEX IF NOT EXISTS "Meeting_tenantId_startAt_idx" ON "Meeting"("tenantId", "startAt")`,
      `CREATE INDEX IF NOT EXISTS "Meeting_contactId_idx" ON "Meeting"("contactId")`,
      // 20261024000008_add_instagram (tabelas novas: o dua_app é o dono)
      `CREATE TABLE IF NOT EXISTS "InstagramAccount" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "pageId" TEXT NOT NULL,
        "pageName" TEXT,
        "igUserId" TEXT NOT NULL,
        "username" TEXT,
        "pageToken" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "InstagramAccount_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "InstagramAccount_tenantId_key" ON "InstagramAccount"("tenantId")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "InstagramAccount_igUserId_key" ON "InstagramAccount"("igUserId")`,
      `CREATE TABLE IF NOT EXISTS "InstagramAutomation" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "trigger" TEXT NOT NULL,
        "keywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        "mediaIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        "dmText" TEXT NOT NULL,
        "publicReplies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        "buttons" JSONB NOT NULL DEFAULT '[]',
        "stageId" TEXT,
        "tag" TEXT,
        "active" BOOLEAN NOT NULL DEFAULT true,
        "runCount" INTEGER NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "InstagramAutomation_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "InstagramAutomation_tenantId_trigger_active_idx" ON "InstagramAutomation"("tenantId", "trigger", "active")`,
      `CREATE TABLE IF NOT EXISTS "InstagramCommentReply" (
        "commentId" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "automationId" TEXT,
        "mediaId" TEXT,
        "username" TEXT,
        "text" TEXT,
        "status" TEXT NOT NULL,
        "error" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "InstagramCommentReply_pkey" PRIMARY KEY ("commentId")
      )`,
      `CREATE INDEX IF NOT EXISTS "InstagramCommentReply_tenantId_createdAt_idx" ON "InstagramCommentReply"("tenantId", "createdAt")`,
      // Tokens da Página ficam aqui: fora do alcance da chave pública do Supabase (sem esses papéis, só loga o erro)
      `REVOKE ALL ON TABLE "InstagramAccount", "InstagramAutomation", "InstagramCommentReply" FROM anon, authenticated`,
      // 20261024000007_add_plan_orders
      `CREATE TABLE IF NOT EXISTS "PlanOrder" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "contactId" TEXT NOT NULL,
        "token" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'AWAITING_PAYMENT',
        "productName" TEXT NOT NULL,
        "value" DOUBLE PRECISION NOT NULL,
        "name" TEXT NOT NULL,
        "phone" TEXT NOT NULL,
        "email" TEXT NOT NULL,
        "cpfCnpj" TEXT NOT NULL,
        "instagramHandle" TEXT NOT NULL,
        "answers" JSONB NOT NULL,
        "diagnosisToken" TEXT,
        "asaasCustomerId" TEXT,
        "asaasPaymentId" TEXT,
        "pixPayload" TEXT,
        "pixQrImage" TEXT,
        "pixExpiresAt" TIMESTAMP(3),
        "paymentCheckedAt" TIMESTAMP(3),
        "paidAt" TIMESTAMP(3),
        "dueAt" TIMESTAMP(3),
        "plan" JSONB,
        "generationState" TEXT,
        "generationError" TEXT,
        "generationStartedAt" TIMESTAMP(3),
        "generatedAt" TIMESTAMP(3),
        "reviewedAt" TIMESTAMP(3),
        "reviewedBy" TEXT,
        "deliveredAt" TIMESTAMP(3),
        "notes" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "PlanOrder_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "PlanOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT "PlanOrder_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "PlanOrder_token_key" ON "PlanOrder"("token")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "PlanOrder_asaasPaymentId_key" ON "PlanOrder"("asaasPaymentId")`,
      `CREATE INDEX IF NOT EXISTS "PlanOrder_tenantId_status_idx" ON "PlanOrder"("tenantId", "status")`,
      `CREATE INDEX IF NOT EXISTS "PlanOrder_contactId_idx" ON "PlanOrder"("contactId")`,
      // 20261025000001_add_notifications
      `CREATE TABLE IF NOT EXISTS "Notification" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "event" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "body" TEXT NOT NULL,
        "url" TEXT,
        "groupKey" TEXT,
        "count" INTEGER NOT NULL DEFAULT 1,
        "readAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "Notification_tenantId_createdAt_idx" ON "Notification"("tenantId", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "Notification_tenantId_groupKey_idx" ON "Notification"("tenantId", "groupKey")`,
      `REVOKE ALL ON TABLE "Notification" FROM anon, authenticated`,
      // 20261027000001_add_message_transcription
      `ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "transcription" TEXT`,
      // 20261027000002_add_lead_won_item
      `ALTER TABLE "PipelineLead" ADD COLUMN IF NOT EXISTS "wonItem" TEXT`,
      // 20261027000003_add_schedule_block
      `CREATE TABLE IF NOT EXISTS "ScheduleBlock" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "title" TEXT,
        "startAt" TIMESTAMP(3) NOT NULL,
        "endAt" TIMESTAMP(3) NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "ScheduleBlock_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "ScheduleBlock_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS "ScheduleBlock_tenantId_startAt_idx" ON "ScheduleBlock"("tenantId", "startAt")`,
      `REVOKE ALL ON TABLE "ScheduleBlock" FROM anon, authenticated`,
      // 20261030000001_add_sales_tasks (tabela nova: o dua_app é o dono)
      `CREATE TABLE IF NOT EXISTS "SalesTask" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "contactId" TEXT NOT NULL,
        "conversationId" TEXT,
        "kind" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "reason" TEXT NOT NULL,
        "dueAt" TIMESTAMP(3) NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'OPEN',
        "source" TEXT NOT NULL DEFAULT 'RULE',
        "ruleKey" TEXT NOT NULL,
        "closedAt" TIMESTAMP(3),
        "closedBy" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "SalesTask_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "SalesTask_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT "SalesTask_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "SalesTask_tenantId_ruleKey_key" ON "SalesTask"("tenantId", "ruleKey")`,
      `CREATE INDEX IF NOT EXISTS "SalesTask_tenantId_status_dueAt_idx" ON "SalesTask"("tenantId", "status", "dueAt")`,
      `CREATE INDEX IF NOT EXISTS "SalesTask_contactId_idx" ON "SalesTask"("contactId")`,
      `REVOKE ALL ON TABLE "SalesTask" FROM anon, authenticated`,
      // 20261103000001_add_client_profile (tabela nova: o dua_app é o dono)
      `CREATE TABLE IF NOT EXISTS "ClientProfile" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "contactId" TEXT,
        "token" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'PENDING',
        "clientStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
        "source" TEXT NOT NULL DEFAULT 'LINK',
        "name" TEXT NOT NULL,
        "brand" TEXT,
        "legalName" TEXT,
        "cnpj" TEXT,
        "cpf" TEXT,
        "email" TEXT,
        "emailAlt" TEXT,
        "phone" TEXT,
        "instagram" TEXT,
        "zipCode" TEXT,
        "street" TEXT,
        "number" TEXT,
        "complement" TEXT,
        "neighborhood" TEXT,
        "city" TEXT,
        "state" TEXT,
        "birthday" TEXT,
        "story" TEXT,
        "feedback" TEXT,
        "notes" TEXT,
        "linkSentAt" TIMESTAMP(3),
        "submittedAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "ClientProfile_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "ClientProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT "ClientProfile_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "ClientProfile_token_key" ON "ClientProfile"("token")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "ClientProfile_contactId_key" ON "ClientProfile"("contactId")`,
      `CREATE INDEX IF NOT EXISTS "ClientProfile_tenantId_status_idx" ON "ClientProfile"("tenantId", "status")`,
      `REVOKE ALL ON TABLE "ClientProfile" FROM anon, authenticated`,
      // As tabelas acima são do dua_app; o postgres (Supabase MCP) precisa delas para importações e correções
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "Notification", "PushSubscription", "SalesTask", "ClientProfile",
        "AppSetting", "InstagramDiagnosis", "PlanOrder", "InstagramAccount", "InstagramAutomation", "InstagramCommentReply" TO postgres`,
      // 20261119000001_meta_conversions
      `ALTER TABLE "MetaCredential" ADD COLUMN IF NOT EXISTS "datasetId" TEXT`,
      `ALTER TABLE "PipelineStage" ADD COLUMN IF NOT EXISTS "metaEvent" TEXT`,
      `CREATE TABLE IF NOT EXISTS "MetaEventLog" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "contactId" TEXT NOT NULL,
        "eventName" TEXT NOT NULL,
        "eventId" TEXT NOT NULL,
        "stageId" TEXT,
        "value" DOUBLE PRECISION,
        "status" TEXT NOT NULL,
        "error" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "MetaEventLog_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "MetaEventLog_tenantId_createdAt_idx" ON "MetaEventLog"("tenantId", "createdAt")`,
      `CREATE INDEX IF NOT EXISTS "MetaEventLog_tenantId_eventId_idx" ON "MetaEventLog"("tenantId", "eventId")`,
      `REVOKE ALL ON TABLE "MetaEventLog" FROM anon, authenticated`,
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "MetaEventLog" TO postgres`,
      // 20261119000002_contact_meta_click (tabela do postgres: aplicar também pelo Supabase)
      `ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "metaFbc" TEXT`,
      `ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "metaFbp" TEXT`,
      // 20261210000001_ai_knowledge (tabela nova: o dua_app cria sozinho)
      `CREATE TABLE IF NOT EXISTS "AiKnowledge" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "kind" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "content" TEXT NOT NULL,
        "url" TEXT,
        "pages" INTEGER NOT NULL DEFAULT 0,
        "status" TEXT NOT NULL DEFAULT 'READY',
        "error" TEXT,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL,
        CONSTRAINT "AiKnowledge_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "AiKnowledge_tenantId_createdAt_idx" ON "AiKnowledge"("tenantId", "createdAt")`,
      `REVOKE ALL ON TABLE "AiKnowledge" FROM anon, authenticated`,
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "AiKnowledge" TO postgres`,
      `CREATE TABLE IF NOT EXISTS "AiUsage" (
        "id" TEXT NOT NULL,
        "tenantId" TEXT NOT NULL,
        "feature" TEXT NOT NULL,
        "model" TEXT NOT NULL,
        "inputTokens" INTEGER NOT NULL DEFAULT 0,
        "cacheReadTokens" INTEGER NOT NULL DEFAULT 0,
        "cacheWriteTokens" INTEGER NOT NULL DEFAULT 0,
        "outputTokens" INTEGER NOT NULL DEFAULT 0,
        "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
      )`,
      `CREATE INDEX IF NOT EXISTS "AiUsage_tenantId_createdAt_idx" ON "AiUsage"("tenantId", "createdAt")`,
      `REVOKE ALL ON TABLE "AiUsage" FROM anon, authenticated`,
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "AiUsage" TO postgres`,
      `CREATE TABLE IF NOT EXISTS "AiConversation" (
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
      )`,
      `CREATE INDEX IF NOT EXISTS "AiConversation_tenantId_active_idx" ON "AiConversation"("tenantId", "active")`,
      `REVOKE ALL ON TABLE "AiConversation" FROM anon, authenticated`,
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "AiConversation" TO postgres`,
      `CREATE TABLE IF NOT EXISTS "AiGap" (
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
      )`,
      `CREATE INDEX IF NOT EXISTS "AiGap_tenantId_status_createdAt_idx" ON "AiGap"("tenantId", "status", "createdAt")`,
      `REVOKE ALL ON TABLE "AiGap" FROM anon, authenticated`,
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "AiGap" TO postgres`,
      // 20261221000001_financeiro_fila_regua (colunas em tabelas do postgres: aplicar também pelo Supabase)
      `ALTER TABLE "FinancialEntry" ADD COLUMN IF NOT EXISTS "asaasCustomerId" TEXT`,
      `ALTER TABLE "FinancialEntry" ADD COLUMN IF NOT EXISTS "invoiceUrl" TEXT`,
      `ALTER TABLE "FinancialEntry" ADD COLUMN IF NOT EXISTS "billingType" TEXT`,
      `ALTER TABLE "FinancialEntry" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "billingPaused" BOOLEAN NOT NULL DEFAULT false`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "billingPauseReason" TEXT`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "billingPausedAt" TIMESTAMP(3)`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "inactiveAt" TIMESTAMP(3)`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "dueDay" INTEGER`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "termMonths" INTEGER NOT NULL DEFAULT 6`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "autoRenew" BOOLEAN NOT NULL DEFAULT true`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "renewalAt" TIMESTAMP(3)`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "nextAdjustmentAt" TIMESTAMP(3)`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "adjustmentIndex" TEXT NOT NULL DEFAULT 'IPCA'`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "adjustmentFloorPercent" DOUBLE PRECISION`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "lastAdjustmentAt" TIMESTAMP(3)`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "listValue" DOUBLE PRECISION`,
      `ALTER TABLE "Contract" ADD COLUMN IF NOT EXISTS "inactiveReason" TEXT`,
      `CREATE TABLE IF NOT EXISTS "BillingNotice" (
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
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "BillingNotice_tenantId_dedupeKey_key" ON "BillingNotice"("tenantId", "dedupeKey")`,
      `CREATE INDEX IF NOT EXISTS "BillingNotice_tenantId_status_scheduledFor_idx" ON "BillingNotice"("tenantId", "status", "scheduledFor")`,
      `CREATE INDEX IF NOT EXISTS "BillingNotice_tenantId_clientKey_idx" ON "BillingNotice"("tenantId", "clientKey")`,
      `CREATE INDEX IF NOT EXISTS "BillingNotice_contactId_idx" ON "BillingNotice"("contactId")`,
      `REVOKE ALL ON TABLE "BillingNotice" FROM anon, authenticated`,
      `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "BillingNotice" TO postgres`,
      // 20261222000001_contact_company_name (PR #106 não espelhou aqui: sem a
      // coluna, ficha do contato e fila do Financeiro quebram em produção)
      `ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "companyName" TEXT`,
    ];
    for (const sql of statements) {
      try {
        await this.$executeRawUnsafe(sql);
      } catch (e: any) {
        this.logger.error(`[ensureSchema] Falhou: ${sql.split('\n')[0]} — ${e.message}`);
      }
    }
    this.logger.log('[ensureSchema] Schema verificado ✓');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  async ping(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }
}
