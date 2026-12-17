import { Body, Controller, Get, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { BriefingsService } from './briefings.service';

/** Briefing que o cliente preenche pelo link /briefing/[token], sem login. */
@Controller('public/briefing')
export class PublicBriefingController {
  constructor(private readonly briefings: BriefingsService) {}

  @Get(':token')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  view(@Param('token') token: string) {
    return this.briefings.publicView(token);
  }

  @Patch(':token')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  draft(@Param('token') token: string, @Body() body: any) {
    return this.briefings.savePublic(token, body, false);
  }

  @Post(':token')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  submit(@Param('token') token: string, @Body() body: any) {
    return this.briefings.savePublic(token, body, body?.draft !== true);
  }
}

/** Tela Briefings do CRM: gerar link, acompanhar e ler as respostas. */
@Controller('briefings')
@UseGuards(JwtAuthGuard)
export class BriefingsController {
  constructor(private readonly briefings: BriefingsService) {}

  @Get()
  list(@Request() req: any) {
    return this.briefings.list(req.user.tenantId);
  }

  @Get(':id')
  get(@Request() req: any, @Param('id') id: string) {
    return this.briefings.get(req.user.tenantId, id);
  }

  @Post()
  create(@Request() req: any, @Body() body: any) {
    return this.briefings.create(req.user.tenantId, body);
  }

  @Patch(':id')
  update(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.briefings.update(req.user.tenantId, id, body);
  }
}
