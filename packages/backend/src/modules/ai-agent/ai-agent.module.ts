import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { WhatsAppCloudModule } from '../whatsapp-cloud/whatsapp-cloud.module';
import { InstagramModule } from '../instagram/instagram.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AiAgentController } from './ai-agent.controller';
import { AiAgentService } from './ai-agent.service';
import { AiAutoReplyService } from './auto-reply.service';

@Module({
  imports: [PrismaModule, WhatsAppCloudModule, InstagramModule, NotificationsModule],
  controllers: [AiAgentController],
  providers: [AiAgentService, AiAutoReplyService],
})
export class AiAgentModule {}
