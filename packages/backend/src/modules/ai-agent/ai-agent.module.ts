import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { WhatsAppCloudModule } from '../whatsapp-cloud/whatsapp-cloud.module';
import { InstagramModule } from '../instagram/instagram.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SchedulingModule } from '../scheduling/scheduling.module';
import { AiAgentController } from './ai-agent.controller';
import { AiAgentService } from './ai-agent.service';
import { AiAutoReplyService } from './auto-reply.service';

@Module({
  imports: [PrismaModule, WhatsAppCloudModule, InstagramModule, NotificationsModule, SchedulingModule],
  controllers: [AiAgentController],
  providers: [AiAgentService, AiAutoReplyService],
})
export class AiAgentModule {}
