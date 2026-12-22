import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards, Request } from '@nestjs/common';
import { FinancialService } from './financial.service';
import { AsaasSyncService } from './asaas-sync.service';
import { BillingNoticesService } from './billing-notices.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@Controller('financial')
@UseGuards(JwtAuthGuard)
export class FinancialController {
  constructor(
    private readonly financialService: FinancialService,
    private readonly asaasSync: AsaasSyncService,
    private readonly billing: BillingNoticesService,
  ) {}

  @Get('summary')
  getSummary(@Request() req: any) {
    return this.financialService.getSummary(req.user.tenantId);
  }

  @Get('dashboard')
  getDashboard(@Request() req: any) {
    return this.financialService.getDashboardMetrics(req.user.tenantId);
  }

  @Get('clientes')
  getClientes(@Request() req: any, @Query('month') month?: string) {
    return this.financialService.getClientes(req.user.tenantId, month);
  }

  /** Fila de trabalho do Financeiro: cards reconciliados, seções e clientes agrupados. */
  @Get('queue')
  getQueue(@Request() req: any, @Query('month') month?: string, @Query('status') status?: string) {
    return this.billing.queue(req.user.tenantId, month, status);
  }

  /** Página do cliente/contato: lifecycle, contratos, cobranças, régua e conversa. */
  @Get('contacts/:contactId/summary')
  getContactSummary(@Request() req: any, @Param('contactId') contactId: string) {
    return this.billing.contactSummary(req.user.tenantId, contactId);
  }

  /** Monta/atualiza os avisos devidos da régua. Nunca envia (modo de aprovação). */
  @Post('notices/refresh')
  refreshNotices(@Request() req: any, @Body() body?: { month?: string }) {
    return this.billing.refresh(req.user.tenantId, body?.month);
  }

  @Post('notices/:id/approve')
  approveNotice(@Request() req: any, @Param('id') id: string) {
    return this.billing.approve(req.user.tenantId, id);
  }

  /** Envia o aviso aprovado (template aprovado na Meta, IA/bot desligados). */
  @Post('notices/:id/send')
  sendNotice(@Request() req: any, @Param('id') id: string) {
    return this.billing.send(req.user.tenantId, id);
  }

  @Post('notices/:id/pause')
  pauseNotice(@Request() req: any, @Param('id') id: string, @Body() body?: { reason?: string }) {
    return this.billing.pause(req.user.tenantId, id, body?.reason);
  }

  /** Dia de vencimento combinado (1-31); fevereiro cai no último dia do mês. */
  @Patch('contracts/:id/due-day')
  setDueDay(@Request() req: any, @Param('id') id: string, @Body() body: { dueDay: number | null }) {
    return this.billing.setDueDay(req.user.tenantId, id, body);
  }

  /** Prazo, renovação e reajuste anual. Não altera valor no Asaas. */
  @Patch('contracts/:id/terms')
  setContractTerms(@Request() req: any, @Param('id') id: string, @Body() body: any) {
    return this.billing.setContractTerms(req.user.tenantId, id, body ?? {});
  }

  @Patch('contracts/:id/billing-pause')
  setBillingPause(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { paused: boolean; reason?: string },
  ) {
    return this.billing.setBillingPause(req.user.tenantId, id, body);
  }

  /** Marca cliente inativo sem apagar histórico (ou reativa). */
  @Patch('contracts/:id/active')
  setContractActive(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { active: boolean; inactiveAt?: string; reason?: string },
  ) {
    return this.billing.setContractActive(req.user.tenantId, id, body);
  }

  /** Marca cadastro inconsistente como inativo ou reativa, mesmo sem contrato ativo. */
  @Patch('client-status')
  setClientStatus(
    @Request() req: any,
    @Body() body: { contactId?: string | null; profileId?: string | null; active: boolean; reason?: string },
  ) {
    return this.billing.setClientProfileActive(req.user.tenantId, body);
  }

  /** Cancela lançamento manual pendente/vencido, com motivo, sem marcar como recebido. */
  @Post('entries/:id/cancel')
  cancelEntry(@Request() req: any, @Param('id') id: string, @Body() body: { reason?: string }) {
    return this.billing.cancelManualEntry(req.user.tenantId, id, body ?? {});
  }

  /** Baixa em dinheiro: Asaas receiveInCash + ressincroniza; lançamento manual vira PAID/CASH. */
  @Post('entries/:id/cash-receipt')
  cashReceipt(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body?: { paidAt?: string; value?: number },
  ) {
    return this.billing.cashReceipt(req.user.tenantId, id, body ?? {});
  }

  @Post('entries')
  createEntry(@Request() req: any, @Body() body: { contractId: string; value: number; dueDate: string; description?: string }) {
    return this.financialService.createEntry(req.user.tenantId, body);
  }

  @Patch('entries/:id/pay')
  togglePay(@Request() req: any, @Param('id') id: string, @Body() body: { paid: boolean }) {
    return this.financialService.togglePay(req.user.tenantId, id, body.paid);
  }

  /** Puxa as cobranças do Asaas para o banco (padrão: 2 meses atrás → mês que vem). */
  @Post('asaas/sync')
  syncAsaas(@Query('monthsBack') monthsBack?: string) {
    const n = Math.min(Math.max(parseInt(monthsBack ?? '2', 10) || 2, 0), 12);
    return this.asaasSync.syncDefaultRange(n);
  }

  @Get('asaas/vinculos')
  getLinks(@Request() req: any) {
    return this.asaasSync.getLinks(req.user.tenantId);
  }

  @Patch('asaas/vinculos/:contractId')
  setLink(@Request() req: any, @Param('contractId') contractId: string, @Body() body: { asaasCustomerId: string | null }) {
    return this.asaasSync.setLink(req.user.tenantId, contractId, body.asaasCustomerId || null);
  }
}
