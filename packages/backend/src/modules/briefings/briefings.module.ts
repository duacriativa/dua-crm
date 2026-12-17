import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BriefingsService } from './briefings.service';
import { BriefingsController, PublicBriefingController } from './briefings.controller';

@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [PublicBriefingController, BriefingsController],
  providers: [BriefingsService],
})
export class BriefingsModule {}
