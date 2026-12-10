import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Request, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AiAgentService } from './ai-agent.service';
import { AiAutoReplyService } from './auto-reply.service';

/** Tela "Agente de IA": canais, jeito de falar, roteiro, base de conhecimento e conversa de teste. */
@Controller('ai-agent')
@UseGuards(JwtAuthGuard)
export class AiAgentController {
  constructor(private readonly agent: AiAgentService, private readonly auto: AiAutoReplyService) {}

  @Get()
  overview(@Request() req: any) {
    return this.agent.overview(req.user.tenantId);
  }

  @Put('config')
  saveConfig(@Request() req: any, @Body() body: any) {
    return this.agent.saveConfig(req.user.tenantId, body ?? {});
  }

  @Post('knowledge')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  addKnowledge(@Request() req: any, @Body() body: any) {
    return this.agent.addKnowledge(req.user.tenantId, body ?? {});
  }

  @Patch('knowledge/:id')
  updateKnowledge(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.agent.updateKnowledge(req.user.tenantId, id, body ?? {});
  }

  @Post('knowledge/:id/refresh')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  refreshKnowledge(@Request() req: any, @Param('id') id: string) {
    return this.agent.refreshKnowledge(req.user.tenantId, id);
  }

  @Delete('knowledge/:id')
  removeKnowledge(@Request() req: any, @Param('id') id: string) {
    return this.agent.removeKnowledge(req.user.tenantId, id);
  }

  @Post('test')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  test(@Request() req: any, @Body() body: any) {
    return this.agent.test(req.user.tenantId, body ?? {});
  }

  /** IA respondendo sozinha nesta conversa? */
  @Get('conversations/:id')
  conversationState(@Request() req: any, @Param('id') id: string) {
    return this.auto.state(req.user.tenantId, id);
  }

  @Put('conversations/:id')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  setConversation(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.auto.setActive(req.user.tenantId, id, !!body?.active);
  }

  /** A IA não soube responder: dispensar ou ensinar a resposta. */
  @Post('gaps/:id/dismiss')
  dismissGap(@Request() req: any, @Param('id') id: string) {
    return this.agent.dismissGap(req.user.tenantId, id);
  }

  @Post('gaps/:id/teach')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  teachGap(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.agent.teachGap(req.user.tenantId, id, body ?? {});
  }
}
