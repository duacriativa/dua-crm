import { Module } from '@nestjs/common';
import { FinancialController } from './financial.controller';
import { FinancialService } from './financial.service';
import { AsaasSyncService } from './asaas-sync.service';
import { BillingNoticesService } from './billing-notices.service';
import { AsaasModule } from '../asaas/asaas.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { MetaAdsModule } from '../meta-ads/meta-ads.module';
import { WhatsAppCloudModule } from '../whatsapp-cloud/whatsapp-cloud.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    AsaasModule,
    PrismaModule,
    MetaAdsModule,
    WhatsAppCloudModule,
    ConversationsModule,
    NotificationsModule,
  ],
  controllers: [FinancialController],
  providers: [FinancialService, AsaasSyncService, BillingNoticesService],
  exports: [FinancialService, AsaasSyncService, BillingNoticesService],
})
export class FinancialModule {}
