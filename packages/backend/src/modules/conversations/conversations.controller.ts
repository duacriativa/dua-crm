import {
  Controller, Get, Post, Patch, Delete, Param, Body, Query, UseGuards, Request,
} from '@nestjs/common';
import { ConversationsService } from './conversations.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@Controller('conversations')
@UseGuards(JwtAuthGuard)
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  /** GET /conversations?status=OPEN&search=ana&channel=WHATSAPP&unread=1&sort=oldest&page=1&limit=30 */
  @Get()
  findAll(
    @Request() req: any,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('channel') channel?: string,
    @Query('unread') unread?: string,
    @Query('sort') sort?: string,
    @Query('waiting') waiting?: string,
  ) {
    return this.conversationsService.findAll(req.user.tenantId, {
      waiting: waiting === '1' || waiting === 'true',
      status,
      search,
      channel,
      unread: unread === '1' || unread === 'true',
      sort,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 30,
    });
  }

  /** GET /conversations/:id */
  @Get(':id')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.conversationsService.findOne(req.user.tenantId, id);
  }

  /** GET /conversations/:id/messages?page=1 */
  @Get(':id/messages')
  getMessages(
    @Request() req: any,
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.conversationsService.getMessages(
      req.user.tenantId,
      id,
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 50,
    );
  }

  /** GET /conversations/:id/activities — notas internas do contato */
  @Get(':id/activities')
  getActivities(@Request() req: any, @Param('id') id: string) {
    return this.conversationsService.getActivities(req.user.tenantId, id);
  }

  /** POST /conversations/:id/notes — nota interna (não vai para o WhatsApp) */
  @Post(':id/notes')
  createNote(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { content: string; authorName?: string; recipientName?: string },
  ) {
    return this.conversationsService.createNote(req.user.tenantId, req.user.id, id, body.content, body.authorName, body.recipientName);
  }

  /** DELETE /conversations/:id/activities/:activityId */
  @Delete(':id/activities/:activityId')
  removeActivity(@Request() req: any, @Param('activityId') activityId: string) {
    return this.conversationsService.removeActivity(req.user.tenantId, activityId);
  }

  /** POST /conversations/start — inicia conversa outbound por telefone */
  @Post('start')
  startConversation(
    @Request() req: any,
    @Body() body: { phone: string; name?: string; message?: string },
  ) {
    return this.conversationsService.startConversation(
      req.user.tenantId,
      body.phone,
      body.name,
      body.message,
    );
  }

  /** POST /conversations/:id/messages — envia mensagem */
  /** POST /conversations/:id/typing — mostra "digitando…" para o cliente enquanto a equipe escreve */
  @Post(':id/typing')
  typing(@Request() req: any, @Param('id') id: string) {
    return this.conversationsService.typing(req.user.tenantId, id);
  }

  @Post(':id/messages')
  sendMessage(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { content: string; quotedExternalId?: string; quotedContent?: string; quotedType?: string },
  ) {
    return this.conversationsService.sendMessage(
      req.user.tenantId, id, body.content,
      body.quotedExternalId, body.quotedContent, body.quotedType,
    );
  }

  /** POST /conversations/:id/template — envia template aprovado (funciona fora da janela de 24h) */
  @Post(':id/template')
  sendTemplate(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { name: string; language: string; components?: any[]; preview?: string },
  ) {
    return this.conversationsService.sendTemplate(
      req.user.tenantId, id, body.name, body.language, body.components ?? [], body.preview,
    );
  }

  /** POST /conversations/:id/suggest-reply — IA sugere uma resposta (não envia nada) */
  @Post(':id/suggest-reply')
  suggestReply(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { previous?: string; draft?: string },
  ) {
    return this.conversationsService.suggestReply(req.user.tenantId, id, body?.previous, body?.draft);
  }

  /** POST /conversations/:id/media — envia mídia (imagem/vídeo/documento/áudio) */
  @Post(':id/media')
  sendMedia(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { base64: string; mediatype: string; filename: string; caption: string },
  ) {
    return this.conversationsService.sendMedia(
      req.user.tenantId,
      id,
      body.base64,
      body.mediatype as any,
      body.filename,
      body.caption || '',
    );
  }

  /** DELETE /conversations/history — apaga todas as conversas e mensagens */
  @Delete('history')
  clearHistory(@Request() req: any) {
    return this.conversationsService.clearHistory(req.user.tenantId);
  }

  /** DELETE /conversations/:id — exclui conversa e mensagens */
  @Delete(':id')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.conversationsService.remove(req.user.tenantId, id);
  }

  /** POST /conversations/:id/messages/:msgId/remedia — recarrega mídia expirada */
  @Post(':id/messages/:msgId/remedia')
  redownloadMedia(
    @Request() req: any,
    @Param('id') id: string,
    @Param('msgId') msgId: string,
  ) {
    return this.conversationsService.redownloadMedia(req.user.tenantId, id, msgId);
  }

  /** POST /conversations/:id/messages/:msgId/transcribe — transcreve um áudio */
  @Post(':id/messages/:msgId/transcribe')
  transcribe(
    @Request() req: any,
    @Param('id') id: string,
    @Param('msgId') msgId: string,
  ) {
    return this.conversationsService.transcribe(req.user.tenantId, id, msgId);
  }

  /** PATCH /conversations/:id/status */
  @Patch(':id/status')
  updateStatus(
    @Request() req: any,
    @Param('id') id: string,
    @Body('status') status: string,
  ) {
    return this.conversationsService.updateStatus(req.user.tenantId, id, status);
  }
}
