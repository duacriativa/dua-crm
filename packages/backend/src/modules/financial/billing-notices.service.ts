import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AsaasService } from '../asaas/asaas.service';
import { AsaasSyncService } from './asaas-sync.service';
import { WhatsAppCloudService } from '../whatsapp-cloud/whatsapp-cloud.service';
import { ConversationsService } from '../conversations/conversations.service';
import { NotifyService } from '../notifications/notify.service';
import { phoneVariants } from '../../common/phone.util';
import { inicioDiaBR } from '../../common/periodo-br.util';
import {
  addDays,
  brDigits,
  classifyLifecycle,
  addMonthsYmd,
  contractSchedule,
  clientKeyOf,
  cancelledEntryDescription,
  contractEligibleForBilling,
  contractMatchesContact,
  currentStage,
  dateToYmd,
  billingGreetingName,
  formatBRL,
  formatDateBR,
  groupEntriesForNotices,
  isContractActive,
  isMonth,
  isOpenEntry,
  isYmd,
  linkVariable,
  manualEntryCancellationBlock,
  monthBounds,
  nineAmFortaleza,
  firstValidBrPhone,
  normalizeBrPhone,
  normalizeName,
  noticeDedupeKey,
  paymentMethodOf,
  renderTemplate,
  round2,
  scheduleForDueDate,
  templateByName,
  todayFortaleza,
  ymdToDate,
} from './billing-rules';
import { QueueStatusFilter, SERVICE_LABELS, buildQueue, serializeEntry, serializeNotice } from './billing-queue';

const ACTIVE_NOTICE_STATUSES = ['PENDING_APPROVAL', 'APPROVED', 'HUMAN'];
const BOT_ACTIVE_STATUSES = ['RUNNING', 'WAITING_REPLY'];
const REFRESH_MS = 60 * 60 * 1000;

/**
 * Fila do Financeiro e régua de cobrança em modo de aprovação (Daniel, 21/12/2026).
 *
 * Nada é enviado automaticamente: o refresh (manual ou pelo relógio de hora em hora)
 * só monta/atualiza avisos PENDING_APPROVAL e tarefas humanas. Enviar exige aviso
 * aprovado, template aprovado na Meta, trava de IA/bot desligados e no máximo uma
 * mensagem por cliente por dia. A régua para quando paga, quando o cliente responde
 * ou quando alguém pausa.
 */
@Injectable()
export class BillingNoticesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BillingNoticesService.name);
  private timer?: NodeJS.Timeout;
  private refreshing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly asaas: AsaasService,
    private readonly asaasSync: AsaasSyncService,
    private readonly cloud: WhatsAppCloudService,
    private readonly conversations: ConversationsService,
    private readonly notify: NotifyService,
  ) {}

  onModuleInit() {
    // Só refresh, nunca envio: autoSend é sempre false.
    setTimeout(() => this.refreshAllTenants().catch(() => {}), 4 * 60 * 1000).unref();
    this.timer = setInterval(() => this.refreshAllTenants().catch(() => {}), REFRESH_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async refreshAllTenants() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const tenants = await this.prisma.contract.groupBy({
        by: ['tenantId'],
        where: { status: 'ACTIVE' },
      });
      for (const { tenantId } of tenants) {
        await this.refresh(tenantId).catch((err) =>
          this.logger.warn(`Refresh da régua falhou (${tenantId}): ${err.message}`),
        );
      }
    } finally {
      this.refreshing = false;
    }
  }

  // ─── Fila ─────────────────────────────────────────────────────────────────

  async queue(tenantId: string, month?: string, status?: string) {
    await this.asaasSync.ensureFresh().catch(() => {});
    const now = new Date();
    const today = todayFortaleza(now);
    const queueMonth = month ?? today.slice(0, 7);
    if (!isMonth(queueMonth)) throw new BadRequestException('month precisa ser YYYY-MM.');
    const statusFilter = (status ?? 'active') as QueueStatusFilter;
    if (!['active', 'inactive', 'all'].includes(statusFilter)) {
      throw new BadRequestException('status precisa ser active, inactive ou all.');
    }
    const { start: monthStart, end: monthEnd, nextStart } = monthBounds(queueMonth);
    const prevMonthStart = monthBounds(addDays(monthStart, -1).slice(0, 7)).start;

    const [contracts, entries, notices, profiles, contacts] = await Promise.all([
      this.prisma.contract.findMany({
        where: { tenantId },
        orderBy: [{ clientName: 'asc' }, { serviceType: 'asc' }],
        include: { contact: { select: { id: true, name: true, companyName: true, phone: true, email: true } } },
      }),
      this.prisma.financialEntry.findMany({
        where: {
          tenantId,
          dueDate: { lt: ymdToDate(nextStart) },
          // Mês anterior (detectar ativo sem cobrança nos dois meses) + mês atual
          // + cobranças abertas de meses anteriores (fila real de hoje)
          // + canceladas antigas, só para histórico no detalhe do cliente.
          OR: [
            { dueDate: { gte: ymdToDate(prevMonthStart) } },
            { status: { in: ['PENDING', 'OVERDUE', 'CANCELLED'] } },
          ],
        },
        orderBy: { dueDate: 'asc' },
      }),
      this.prisma.billingNotice.findMany({
        where: {
          tenantId,
          OR: [
            { status: { in: [...ACTIVE_NOTICE_STATUSES, 'REPLIED'] } },
            { dueDate: { gte: ymdToDate(addDays(monthStart, -92)) } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      // Ficha do cliente: status ativo/inativo mesmo sem contrato no Financeiro
      this.prisma.clientProfile.findMany({
        where: { tenantId },
        select: { id: true, contactId: true, clientStatus: true, name: true, brand: true, legalName: true, email: true, phone: true },
      }),
      this.prisma.contact.findMany({
        where: { tenantId },
        select: { id: true, name: true, phone: true, email: true, type: true },
      }),
    ]);

    // Cobrança do Asaas sem contrato: o sync guarda lançamento órfão quando o tenant
    // é inequívoco; esta consulta cobre o restante (ex.: multi-tenant) sem quebrar
    // a tela se o Asaas estiver fora.
    const orphanAsaas = await this.asaasOrphanEntries(queueMonth, monthStart, monthEnd, entries);

    return buildQueue({
      month: queueMonth,
      today,
      now,
      statusFilter,
      contracts: contracts.map((c) => ({
        id: c.id,
        clientName: c.clientName,
        clientEmail: c.clientEmail,
        clientPhone: c.clientPhone,
        contactId: c.contactId,
        contactName: c.contact?.name ?? null,
        contactPhone: c.contact?.phone ?? null,
        contactEmail: c.contact?.email ?? null,
        asaasCustomerId: c.asaasCustomerId,
        serviceType: c.serviceType,
        monthlyValue: c.monthlyValue,
        status: c.status,
        startsAt: c.startsAt,
        endsAt: c.endsAt,
        billingPaused: c.billingPaused,
        billingPauseReason: c.billingPauseReason,
        inactiveAt: c.inactiveAt,
        inactiveReason: c.inactiveReason,
        cancelledAt: c.cancelledAt,
        cancellationReason: c.cancellationReason,
        dueDay: c.dueDay,
        termMonths: c.termMonths,
        autoRenew: c.autoRenew,
        renewalAt: c.renewalAt,
        nextAdjustmentAt: c.nextAdjustmentAt,
        adjustmentIndex: c.adjustmentIndex,
        adjustmentFloorPercent: c.adjustmentFloorPercent,
        lastAdjustmentAt: c.lastAdjustmentAt,
        listValue: c.listValue,
      })),
      entries: [...entries, ...orphanAsaas],
      notices,
      profiles,
      contacts,
    });
  }

  private orphanCache = new Map<string, { at: number; payments: any[]; customers: any[] }>();

  /**
   * Cobranças do Asaas do mês que não viraram lançamento nem pertencem a contrato
   * de nenhum tenant. Falha graciosa: Asaas fora ou lento devolve vazio e a fila
   * abre do mesmo jeito. Cache de 5 minutos por mês.
   */
  private async asaasOrphanEntries(month: string, monthStart: string, monthEnd: string, known: { asaasPaymentId: string | null }[]) {
    if (!process.env.ASAAS_API_KEY) return [];
    try {
      let cached = this.orphanCache.get(month);
      if (!cached || Date.now() - cached.at > 5 * 60 * 1000) {
        const fetchAll = Promise.all([
          this.asaas.getPaymentsByDueRange(monthStart, monthEnd),
          this.asaas.getAllCustomers(),
        ]);
        const timeout = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('timeout')), 4000).unref(),
        );
        const [payments, customers] = await Promise.race([fetchAll, timeout]);
        cached = { at: Date.now(), payments, customers };
        this.orphanCache.set(month, cached);
      }
      const knownIds = new Set(known.map((e) => e.asaasPaymentId).filter(Boolean));
      const candidates = cached.payments.filter(
        (p) => !p.deleted && p.status !== 'REFUNDED' && p.status !== 'REFUND_REQUESTED' && !knownIds.has(p.id),
      );
      if (!candidates.length) return [];
      const [linkedContracts, planOrders] = await Promise.all([
        this.prisma.contract.findMany({
          where: { asaasCustomerId: { in: [...new Set(candidates.map((p) => p.customer))] } },
          select: { asaasCustomerId: true },
        }),
        this.prisma.planOrder.findMany({
          where: {
            OR: [
              { asaasPaymentId: { in: candidates.map((p) => p.id) } },
              { id: { in: candidates.map((p) => p.externalReference).filter(Boolean) } },
            ],
          },
          select: { id: true, asaasPaymentId: true },
        }),
      ]);
      const linkedCustomers = new Set(linkedContracts.map((c) => c.asaasCustomerId));
      const planPaymentIds = new Set(planOrders.map((o) => o.asaasPaymentId));
      const planOrderIds = new Set(planOrders.map((o) => o.id));
      const customerName = new Map(cached.customers.map((c) => [c.id, c.name]));
      return candidates
        .filter(
          (p) =>
            !linkedCustomers.has(p.customer) &&
            !planPaymentIds.has(p.id) &&
            !(p.externalReference && planOrderIds.has(p.externalReference)),
        )
        .map((p) => ({
          id: `asaas:${p.id}`,
          contractId: null,
          asaasPaymentId: p.id,
          asaasCustomerId: p.customer,
          invoiceUrl: p.invoiceUrl ?? null,
          billingType: p.billingType ?? null,
          paymentMethod: paymentMethodOf(p),
          description: p.description ?? null,
          value: Number(p.value ?? 0),
          status:
            p.status === 'RECEIVED' || p.status === 'CONFIRMED' || p.status === 'RECEIVED_IN_CASH'
              ? 'PAID'
              : p.status === 'OVERDUE'
                ? 'OVERDUE'
                : 'PENDING',
          dueDate: p.dueDate,
          paidAt: p.clientPaymentDate || p.paymentDate || p.confirmedDate || null,
          clientName: customerName.get(p.customer) ?? p.customer,
        }));
    } catch (err: any) {
      this.logger.warn(`Consulta de cobranças órfãs do Asaas falhou (${month}): ${err.message}`);
      return [];
    }
  }

  // ─── Refresh: monta a fila devida, nunca envia ────────────────────────────

  async refresh(tenantId: string, month?: string) {
    await this.asaasSync.ensureFresh().catch(() => {});
    if (month !== undefined && !isMonth(month)) throw new BadRequestException('month precisa ser YYYY-MM.');
    const now = new Date();
    const today = todayFortaleza(now);
    const cutoff = month ? (monthBounds(month).end < today ? monthBounds(month).end : today) : today;

    const contracts = await this.prisma.contract.findMany({
      where: { tenantId, status: 'ACTIVE' },
      include: { contact: { select: { id: true, name: true, companyName: true, phone: true, email: true } } },
    });
    const eligible = new Map<string, { contract: (typeof contracts)[number]; phone: string; clientKey: string }>();
    for (const contract of contracts) {
      const elig = contractEligibleForBilling(contract, contract.contact?.phone);
      if (elig.ok && elig.phone) {
        eligible.set(contract.id, { contract, phone: elig.phone, clientKey: clientKeyOf(contract) });
      }
    }

    const entries = eligible.size
      ? await this.prisma.financialEntry.findMany({
          where: {
            tenantId,
            contractId: { in: [...eligible.keys()] },
            // Régua só cobra pela cobrança sincronizada do Asaas. Lançamento
            // manual vencido ou duplicado é divergência para humano, nunca aviso.
            asaasPaymentId: { not: null },
            status: { in: ['PENDING', 'OVERDUE'] },
            // Aviso de 3 dias antes pode ser devido para vencimento de até ~2 semanas
            dueDate: { lt: ymdToDate(addDays(cutoff, 16)) },
          },
          orderBy: { dueDate: 'asc' },
        })
      : [];
    const groups = groupEntriesForNotices(
      entries.map((entry) => ({ entry, clientKey: eligible.get(entry.contractId!)!.clientKey })),
    );

    const eligibleContactIds = [...new Set([...eligible.values()].map((e) => e.contract.contactId).filter(Boolean) as string[])];
    const profiles = eligibleContactIds.length
      ? await this.prisma.clientProfile.findMany({
          where: { tenantId, contactId: { in: eligibleContactIds } },
          select: { contactId: true, name: true, brand: true },
        })
      : [];
    const profileByContact = new Map(profiles.map((pr) => [pr.contactId, pr]));

    const existing = await this.prisma.billingNotice.findMany({
      where: {
        tenantId,
        OR: [
          { status: { in: ACTIVE_NOTICE_STATUSES } },
          { dedupeKey: { in: groups.map((g) => noticeDedupeKey(g.clientKey, g.dueDate, currentStage(scheduleForDueDate(g.dueDate), cutoff)?.stage ?? 'BEFORE_3')) } },
        ],
      },
    });
    const byDedupe = new Map(existing.map((n) => [n.dedupeKey, n]));
    const touched = new Set<string>();
    let created = 0;
    let updated = 0;

    for (const group of groups) {
      const stage = currentStage(scheduleForDueDate(group.dueDate), cutoff);
      if (!stage) continue;
      const dedupeKey = noticeDedupeKey(group.clientKey, group.dueDate, stage.stage);
      const notice = byDedupe.get(dedupeKey);
      // Já enviado, respondido ou pausado na mão: refresh não ressuscita nem duplica.
      if (notice && !ACTIVE_NOTICE_STATUSES.includes(notice.status)) continue;

      const groupContracts = group.contractIds.map((id) => eligible.get(id)!).filter(Boolean);
      const main = groupContracts[0];
      const recipientName = main.contract.contact?.name ?? main.contract.clientName;
      const profile = main.contract.contactId ? profileByContact.get(main.contract.contactId) : undefined;
      const amount = round2(group.amount);
      const vars = {
        nome: billingGreetingName({
          profileName: profile?.name,
          profileBrand: profile?.brand,
          contactName: main.contract.contact?.name,
          contactCompanyName: main.contract.contact?.companyName,
          clientName: main.contract.clientName,
        }),
        valor: formatBRL(amount),
        data: formatDateBR(group.dueDate),
        link: linkVariable(group.invoiceUrls),
      };
      const template = templateByName(stage.templateName);
      const messagePreview = template
        ? renderTemplate(template.body, vars)
        : `*Financeiro*:\n[Humano] ${main.contract.clientName}: mensalidade de ${vars.valor} com vencimento em ${vars.data} segue em aberto após 5 dias úteis. Link da fatura: ${vars.link}. Conversa humana, sem novo aviso automático.`;
      const data = {
        clientKey: group.clientKey,
        contactId: main.contract.contactId,
        contractIds: group.contractIds,
        entryIds: group.entries.map((e) => e.id),
        stage: stage.stage,
        scheduledFor: stage.scheduledFor,
        dueDate: ymdToDate(group.dueDate),
        amount,
        templateName: stage.templateName,
        messagePreview,
        recipientName,
        phone: main.phone,
        dedupeKey,
      };

      if (!notice) {
        const createdNotice = await this.prisma.billingNotice.create({
          data: { tenantId, ...data, status: stage.stage === 'HUMAN_5BD' ? 'HUMAN' : 'PENDING_APPROVAL' },
        });
        created++;
        touched.add(createdNotice.id);
        if (stage.stage === 'HUMAN_5BD') await this.humanSideEffects(createdNotice, main.contract.clientName);
        continue;
      }

      touched.add(notice.id);
      const amountChanged = Math.abs(notice.amount - amount) > 0.005;
      const entriesChanged = notice.entryIds.slice().sort().join() !== data.entryIds.slice().sort().join();
      const changed =
        amountChanged ||
        entriesChanged ||
        notice.contractIds.slice().sort().join() !== data.contractIds.slice().sort().join() ||
        notice.phone !== data.phone ||
        notice.recipientName !== data.recipientName ||
        notice.templateName !== data.templateName ||
        notice.messagePreview !== data.messagePreview ||
        notice.scheduledFor.getTime() !== data.scheduledFor.getTime();
      const toHuman = stage.stage === 'HUMAN_5BD' && notice.status !== 'HUMAN';
      if (!changed && !toHuman) continue;

      const updatedNotice = await this.prisma.billingNotice.update({
        where: { id: notice.id },
        data: {
          ...data,
          // Valor ou cobranças mudaram depois da aprovação: aprovar de novo.
          ...(toHuman
            ? { status: 'HUMAN', approvedAt: null }
            : notice.status === 'APPROVED' && (amountChanged || entriesChanged)
              ? { status: 'PENDING_APPROVAL', approvedAt: null }
              : {}),
        },
      });
      updated++;
      if (toHuman) await this.humanSideEffects(updatedNotice, main.contract.clientName);
    }

    // Limpeza: aviso ativo que não é mais a etapa vigente (pagou, pausou, inativou,
    // perdeu vínculo/telefone ou foi substituído pela etapa seguinte) sai da fila.
    for (const notice of existing) {
      if (!ACTIVE_NOTICE_STATUSES.includes(notice.status) || touched.has(notice.id)) continue;
      const scheduledDay = dateToYmd(notice.scheduledFor) ?? today;
      const noticeEntries = await this.prisma.financialEntry.findMany({
        where: { id: { in: notice.entryIds } },
        select: { id: true, status: true, asaasPaymentId: true },
      });
      const allSettled = noticeEntries.length > 0 && noticeEntries.every((e) => !isOpenEntry(e));
      const hasManualEntry = noticeEntries.some((e) => !e.asaasPaymentId);
      const noticeContracts = await this.prisma.contract.findMany({
        where: { id: { in: notice.contractIds } },
        select: { id: true, status: true, billingPaused: true },
      });
      let reason: string | null = null;
      if (allSettled) reason = 'paid';
      else if (hasManualEntry) reason = 'asaas_divergence';
      else if (noticeContracts.length && noticeContracts.every((c) => !isContractActive(c))) reason = 'inactive';
      else if (noticeContracts.length && noticeContracts.every((c) => c.billingPaused)) reason = 'paused';
      else if (scheduledDay <= cutoff) reason = 'superseded';
      if (!reason) continue;
      await this.pauseNoticeRow(notice, reason);
      updated++;
    }

    const [pendingApproval, human] = await Promise.all([
      this.prisma.billingNotice.count({ where: { tenantId, status: 'PENDING_APPROVAL' } }),
      this.prisma.billingNotice.count({ where: { tenantId, status: 'HUMAN' } }),
    ]);
    return { created, updated, pendingApproval, human };
  }

  /** Etapa humana: tarefa para Daniel/Ariela + aviso interno, uma vez por aviso. */
  private async humanSideEffects(notice: { id: string; tenantId: string; contactId: string | null; phone: string | null; recipientName: string | null; scheduledFor: Date; amount: number; dueDate: Date }, clientName: string) {
    const contact = await this.ensureContact(notice.tenantId, {
      contactId: notice.contactId,
      name: notice.recipientName ?? clientName,
      phone: notice.phone,
    }).catch(() => null);
    if (contact) {
      if (!notice.contactId) {
        await this.prisma.billingNotice.update({ where: { id: notice.id }, data: { contactId: contact.id } }).catch(() => {});
      }
      // source BILLING: a sincronização de tarefas do comercial não fecha esta tarefa.
      await this.prisma.salesTask.createMany({
        data: [
          {
            tenantId: notice.tenantId,
            contactId: contact.id,
            kind: 'BILLING',
            title: `Cobrança: ${clientName}`.slice(0, 200),
            reason:
              `Mensalidade de ${formatBRL(notice.amount)} com vencimento em ${formatDateBR(dateToYmd(notice.dueDate)!)} ` +
              `segue em aberto após 5 dias úteis. Régua automática parou: conversa humana do financeiro, sem IA nem bot.`,
            dueAt: notice.scheduledFor,
            status: 'OPEN',
            source: 'BILLING',
            ruleKey: `billing:${notice.id}`,
          },
        ],
        skipDuplicates: true,
      });
    }
    await this.notify.send(notice.tenantId, 'billing', {
      title: 'Cobrança passou para humano',
      body: `${clientName}: ${formatBRL(notice.amount)} vencido em ${formatDateBR(dateToYmd(notice.dueDate)!)} segue em aberto.`,
      url: '/dashboard/financeiro',
      tag: `billing-human-${notice.id}`,
      once: `billing-human:${notice.id}`,
    });
  }

  // ─── Aprovar, enviar, pausar ──────────────────────────────────────────────

  private async loadNotice(tenantId: string, id: string) {
    const notice = await this.prisma.billingNotice.findFirst({ where: { id, tenantId } });
    if (!notice) throw new NotFoundException('Aviso de cobrança não encontrado.');
    return notice;
  }

  async approve(tenantId: string, id: string) {
    const notice = await this.loadNotice(tenantId, id);
    if (notice.status === 'APPROVED') return serializeNotice(notice);
    if (notice.status !== 'PENDING_APPROVAL') {
      throw new UnprocessableEntityException(`Aviso em ${notice.status} não pode ser aprovado.`);
    }
    const updated = await this.prisma.billingNotice.update({
      where: { id },
      data: { status: 'APPROVED', approvedAt: new Date(), lastError: null },
    });
    return serializeNotice(updated);
  }

  async pause(tenantId: string, id: string, reason?: string) {
    const notice = await this.loadNotice(tenantId, id);
    if (notice.status === 'PAUSED') return serializeNotice(notice);
    if (notice.status === 'SENT' || notice.status === 'REPLIED') {
      throw new UnprocessableEntityException('Aviso já enviado não pausa: pause a régua do contrato para parar os próximos.');
    }
    const text = reason?.trim() || 'Pausado manualmente no Financeiro';
    const updated = await this.prisma.billingNotice.update({
      where: { id },
      data: { status: 'PAUSED', pausedReason: `manual:${text}` },
    });
    // Pausar o aviso pausa a régua do cliente: negociação não recebe a etapa seguinte.
    if (notice.contractIds.length) {
      await this.prisma.contract.updateMany({
        where: { id: { in: notice.contractIds }, tenantId },
        data: { billingPaused: true, billingPauseReason: text, billingPausedAt: new Date() },
      });
    }
    if (notice.status === 'HUMAN') await this.closeHumanTask(tenantId, notice.id);
    return serializeNotice(updated);
  }

  async send(tenantId: string, id: string) {
    const notice = await this.loadNotice(tenantId, id);
    if (notice.status !== 'APPROVED') {
      throw new UnprocessableEntityException('Aviso precisa estar aprovado antes do envio.');
    }
    if (!notice.templateName) {
      throw new UnprocessableEntityException('Etapa humana não tem mensagem automática para enviar.');
    }
    const today = todayFortaleza();

    // Revalida na hora do envio: pagou, pausou, inativou ou mudou o valor, não sai.
    const [entries, contracts] = await Promise.all([
      this.prisma.financialEntry.findMany({ where: { id: { in: notice.entryIds }, tenantId } }),
      this.prisma.contract.findMany({
        where: { id: { in: notice.contractIds }, tenantId },
        include: { contact: { select: { id: true, name: true, companyName: true, phone: true, email: true } } },
      }),
    ]);
    const openEntries = entries.filter(isOpenEntry);
    if (openEntries.some((e) => !e.asaasPaymentId)) {
      await this.pauseNoticeRow(notice, 'asaas_divergence');
      throw new UnprocessableEntityException(
        'Aviso incluía lançamento manual sem confirmação no Asaas: pausado por divergência, nada foi enviado.',
      );
    }
    if (!openEntries.length) {
      await this.pauseNoticeRow(notice, 'paid');
      throw new UnprocessableEntityException('Cobrança já paga ou cancelada: aviso pausado, nada foi enviado.');
    }
    const openAmount = round2(openEntries.reduce((s, e) => s + e.value, 0));
    if (Math.abs(openAmount - notice.amount) > 0.005 || openEntries.length !== notice.entryIds.length) {
      await this.prisma.billingNotice.update({
        where: { id },
        data: { status: 'PENDING_APPROVAL', approvedAt: null, amount: openAmount, entryIds: openEntries.map((e) => e.id) },
      });
      throw new UnprocessableEntityException('Valor em aberto mudou desde a aprovação: confira e aprove de novo.');
    }
    const main = contracts[0];
    if (!main || contracts.some((c) => !isContractActive(c) || c.billingPaused || !c.asaasCustomerId)) {
      throw new UnprocessableEntityException('Cliente inativo, pausado ou sem vínculo com o Asaas: aviso não enviado.');
    }
    const phone = firstValidBrPhone([main.contact?.phone, main.clientPhone, notice.phone]);
    if (!phone) throw new UnprocessableEntityException('Telefone de WhatsApp ausente ou inválido: aviso não enviado.');
    const invoiceUrls = [...new Set(openEntries.map((e) => e.invoiceUrl).filter(Boolean) as string[])];
    if (!invoiceUrls.length) {
      throw new UnprocessableEntityException('Cobrança sem link de fatura: sincronize com o Asaas antes de enviar.');
    }

    // Uma mensagem por cliente por dia.
    const sentToday = await this.prisma.billingNotice.findFirst({
      where: {
        tenantId,
        clientKey: notice.clientKey,
        id: { not: id },
        status: { in: ['SENT', 'REPLIED'] },
        sentAt: { gte: inicioDiaBR(today) },
      },
      select: { id: true },
    });
    if (sentToday) {
      throw new UnprocessableEntityException('Já foi enviado um aviso para este cliente hoje: um por dia.');
    }

    // Template precisa existir e estar aprovado na Meta, senão nada sai.
    let templates: any[];
    try {
      templates = await this.cloud.listTemplates(tenantId);
    } catch (err: any) {
      const message = `Não foi possível conferir os templates do WhatsApp: ${err.message}`;
      await this.prisma.billingNotice.update({ where: { id }, data: { lastError: message } });
      throw new UnprocessableEntityException(message);
    }
    const approvedTemplate = templates.find(
      (t) => t.name === notice.templateName && t.language === 'pt_BR' && t.status === 'APPROVED',
    );
    if (!approvedTemplate) {
      const message = `Template ${notice.templateName} não existe ou não está aprovado na Meta: nada foi enviado.`;
      await this.prisma.billingNotice.update({ where: { id }, data: { lastError: message } });
      throw new UnprocessableEntityException(message);
    }

    const contact = await this.ensureContact(tenantId, {
      contactId: main.contactId ?? notice.contactId,
      name: main.contact?.name ?? main.clientName,
      phone,
      email: main.contact?.email ?? main.clientEmail,
    });
    const conversation = await this.ensureConversation(tenantId, contact.id, phone);

    // Trava: IA desligada na conversa e bots do contato assumidos pelo humano,
    // antes de qualquer envio. A régua nunca liga IA, bot ou follow-up.
    await this.disableAiAndBots(tenantId, contact.id, conversation.id);

    const recipientName = main.contact?.name ?? notice.recipientName ?? main.clientName;
    const profile = main.contactId
      ? await this.prisma.clientProfile.findFirst({
          where: { tenantId, contactId: main.contactId },
          select: { name: true, brand: true },
        })
      : null;
    const vars = {
      nome: billingGreetingName({
        profileName: profile?.name,
        profileBrand: profile?.brand,
        contactName: main.contact?.name,
        contactCompanyName: main.contact?.companyName,
        clientName: main.clientName,
      }),
      valor: formatBRL(notice.amount),
      data: formatDateBR(dateToYmd(notice.dueDate)!),
      link: linkVariable(invoiceUrls),
    };
    const template = templateByName(notice.templateName);
    const preview = template ? renderTemplate(template.body, vars) : notice.messagePreview;
    const components = [
      {
        type: 'body',
        parameters: [vars.nome, vars.valor, vars.data, vars.link].map((text) => ({ type: 'text', text })),
      },
    ];

    try {
      await this.conversations.sendTemplate(tenantId, conversation.id, notice.templateName, 'pt_BR', components, preview, {
        senderName: 'Financeiro',
      });
    } catch (err: any) {
      await this.prisma.billingNotice.update({ where: { id }, data: { lastError: err.message } });
      throw new UnprocessableEntityException(`Envio do aviso falhou: ${err.message}`);
    }

    const updated = await this.prisma.billingNotice.update({
      where: { id },
      data: {
        status: 'SENT',
        sentAt: new Date(),
        conversationId: conversation.id,
        contactId: contact.id,
        phone,
        recipientName,
        messagePreview: preview,
        lastError: null,
      },
    });
    return serializeNotice(updated);
  }

  // ─── Contrato: pausa da régua e ativo/inativo ─────────────────────────────

  private contractSummary(c: any) {
    return {
      id: c.id,
      clientName: c.clientName,
      serviceType: c.serviceType,
      serviceLabel: SERVICE_LABELS[c.serviceType] ?? c.serviceType,
      monthlyValue: round2(c.monthlyValue),
      status: c.status,
      active: isContractActive(c),
      linked: !!c.asaasCustomerId,
      asaasCustomerId: c.asaasCustomerId,
      contactId: c.contactId,
      billingPaused: c.billingPaused,
      billingPauseReason: c.billingPauseReason,
      billingPausedAt: c.billingPausedAt?.toISOString() ?? null,
      inactiveAt: (c.inactiveAt ?? c.cancelledAt)?.toISOString() ?? null,
      inactiveReason: c.inactiveReason ?? c.cancellationReason,
      dueDay: c.dueDay ?? null,
      startsAt: dateToYmd(c.startsAt),
      schedule: contractSchedule(c, todayFortaleza(new Date())),
    };
  }

  /** Dia de vencimento combinado do contrato (1-31 ou null). Fevereiro: último dia. */
  async setDueDay(tenantId: string, contractId: string, body: { dueDay: number | null }) {
    const dueDay = body?.dueDay;
    if (dueDay !== null && (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)) {
      throw new BadRequestException('dueDay precisa ser um inteiro de 1 a 31, ou null.');
    }
    const contract = await this.prisma.contract.findFirst({ where: { id: contractId, tenantId } });
    if (!contract) throw new NotFoundException('Contrato não encontrado.');
    const updated = await this.prisma.contract.update({ where: { id: contractId }, data: { dueDay } });
    return this.contractSummary(updated);
  }

  /**
   * Prazo, renovação e reajuste anual do contrato. Informando início e prazo,
   * renovação e próximo reajuste (12 meses) são calculados se não vierem
   * prontos. Contrato antigo sem início conhecido fica sem data até completar.
   * Nada aqui altera valor no Asaas.
   */
  async setContractTerms(
    tenantId: string,
    contractId: string,
    body: {
      startsAt?: string | null;
      termMonths?: number;
      autoRenew?: boolean;
      renewalAt?: string | null;
      nextAdjustmentAt?: string | null;
      adjustmentIndex?: string;
      adjustmentFloorPercent?: number | null;
      lastAdjustmentAt?: string | null;
      listValue?: number | null;
    },
  ) {
    const contract = await this.prisma.contract.findFirst({ where: { id: contractId, tenantId } });
    if (!contract) throw new NotFoundException('Contrato não encontrado.');
    const termMonths = body?.termMonths ?? contract.termMonths ?? 6;
    if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 60) {
      throw new BadRequestException('termMonths precisa ser um inteiro de 1 a 60.');
    }
    const floor = body?.adjustmentFloorPercent;
    if (floor !== undefined && floor !== null && (!Number.isFinite(floor) || floor < 0 || floor > 100)) {
      throw new BadRequestException('adjustmentFloorPercent precisa estar entre 0 e 100, ou null.');
    }
    if (body?.listValue !== undefined && body.listValue !== null && (!Number.isFinite(body.listValue) || body.listValue < 0)) {
      throw new BadRequestException('listValue precisa ser um valor válido, ou null.');
    }
    const day = (v: string | null | undefined, field: string) => {
      if (v === undefined) return undefined;
      if (v === null || v === '') return null;
      const ymd = dateToYmd(v);
      if (!ymd || !isYmd(ymd)) throw new BadRequestException(`${field} precisa ser uma data válida.`);
      return ymd;
    };
    const startsAt = day(body?.startsAt, 'startsAt');
    let renewalAt = day(body?.renewalAt, 'renewalAt');
    let nextAdjustmentAt = day(body?.nextAdjustmentAt, 'nextAdjustmentAt');
    if (startsAt && renewalAt === undefined) renewalAt = addMonthsYmd(startsAt, termMonths);
    if (startsAt && nextAdjustmentAt === undefined) nextAdjustmentAt = addMonthsYmd(startsAt, 12);
    const updated = await this.prisma.contract.update({
      where: { id: contractId },
      data: {
        ...(startsAt ? { startsAt: ymdToDate(startsAt) } : {}),
        termMonths,
        ...(body?.autoRenew !== undefined ? { autoRenew: !!body.autoRenew } : {}),
        ...(renewalAt !== undefined ? { renewalAt: renewalAt ? ymdToDate(renewalAt) : null } : {}),
        ...(nextAdjustmentAt !== undefined ? { nextAdjustmentAt: nextAdjustmentAt ? ymdToDate(nextAdjustmentAt) : null } : {}),
        ...(body?.adjustmentIndex ? { adjustmentIndex: body.adjustmentIndex.trim().slice(0, 30) } : {}),
        ...(floor !== undefined ? { adjustmentFloorPercent: floor } : {}),
        ...(body?.lastAdjustmentAt !== undefined
          ? { lastAdjustmentAt: day(body.lastAdjustmentAt, 'lastAdjustmentAt') ? ymdToDate(day(body.lastAdjustmentAt, 'lastAdjustmentAt')!) : null }
          : {}),
        ...(body?.listValue !== undefined ? { listValue: body.listValue } : {}),
      },
    });
    return this.contractSummary(updated);
  }

  async setBillingPause(tenantId: string, contractId: string, body: { paused: boolean; reason?: string }) {
    if (typeof body?.paused !== 'boolean') throw new BadRequestException('paused precisa ser true ou false.');
    const contract = await this.prisma.contract.findFirst({ where: { id: contractId, tenantId } });
    if (!contract) throw new NotFoundException('Contrato não encontrado.');
    const updated = await this.prisma.contract.update({
      where: { id: contractId },
      data: body.paused
        ? { billingPaused: true, billingPauseReason: body.reason?.trim() || 'Pausado no Financeiro', billingPausedAt: new Date() }
        : { billingPaused: false, billingPauseReason: null, billingPausedAt: null },
    });
    if (body.paused) {
      const notices = await this.prisma.billingNotice.findMany({
        where: { tenantId, status: { in: ['PENDING_APPROVAL', 'APPROVED'] }, contractIds: { has: contractId } },
      });
      for (const notice of notices) await this.pauseNoticeRow(notice, 'paused');
    }
    return this.contractSummary(updated);
  }

  async setContractActive(
    tenantId: string,
    contractId: string,
    body: { active: boolean; inactiveAt?: string; reason?: string },
  ) {
    if (typeof body?.active !== 'boolean') throw new BadRequestException('active precisa ser true ou false.');
    const contract = await this.prisma.contract.findFirst({ where: { id: contractId, tenantId } });
    if (!contract) throw new NotFoundException('Contrato não encontrado.');

    if (body.active) {
      const updated = await this.prisma.contract.update({
        where: { id: contractId },
        data: { status: 'ACTIVE', inactiveAt: null, inactiveReason: null, cancelledAt: null, cancellationReason: null },
      });
      return this.contractSummary(updated);
    }

    let inactiveAt = new Date();
    if (body.inactiveAt) {
      const day = dateToYmd(body.inactiveAt);
      if (!day || !isYmd(day)) throw new BadRequestException('inactiveAt precisa ser uma data válida.');
      inactiveAt = body.inactiveAt.length <= 10 ? ymdToDate(day) : new Date(body.inactiveAt);
    }
    const updated = await this.prisma.contract.update({
      where: { id: contractId },
      data: {
        // Cancelado continua cancelado; os demais viram FINISHED com data e motivo.
        status: contract.status === 'CANCELLED' ? 'CANCELLED' : 'FINISHED',
        inactiveAt,
        inactiveReason: body.reason?.trim() || contract.inactiveReason || 'Cliente inativado no Financeiro',
      },
    });
    const notices = await this.prisma.billingNotice.findMany({
      where: { tenantId, status: { in: ACTIVE_NOTICE_STATUSES }, contractIds: { has: contractId } },
    });
    for (const notice of notices) await this.pauseNoticeRow(notice, 'inactive');
    return this.contractSummary(updated);
  }

  /**
   * Marca ou reativa o cadastro do cliente na fila, mesmo sem contrato ativo.
   * A ficha ClientProfile guarda o status; contato sem ficha ganha uma ficha
   * interna para não apagar o tipo/histórico do contato. Contrato encerrado
   * continua mandando no status do cliente até alguém reativar o contrato.
   */
  async setClientProfileActive(
    tenantId: string,
    body: { contactId?: string | null; profileId?: string | null; active: boolean; reason?: string },
  ) {
    if (typeof body?.active !== 'boolean') throw new BadRequestException('active precisa ser true ou false.');
    if (!body.contactId && !body.profileId) throw new BadRequestException('Informe o cadastro para alterar o status.');

    let profile = body.profileId
      ? await this.prisma.clientProfile.findFirst({ where: { id: body.profileId, tenantId } })
      : null;
    if (body.profileId && !profile) throw new NotFoundException('Cadastro do cliente não encontrado.');

    let contact = body.contactId
      ? await this.prisma.contact.findFirst({ where: { id: body.contactId, tenantId } })
      : null;
    if (body.contactId && !contact) throw new NotFoundException('Contato do cliente não encontrado.');
    if (!profile && contact) {
      profile = await this.prisma.clientProfile.findFirst({ where: { tenantId, contactId: contact.id } });
    }
    if (profile?.contactId && !contact) {
      contact = await this.prisma.contact.findFirst({ where: { id: profile.contactId, tenantId } });
    }

    const clientStatus = body.active ? 'ACTIVE' : 'INACTIVE';
    if (profile) {
      profile = await this.prisma.clientProfile.update({
        where: { id: profile.id },
        data: {
          clientStatus,
          notes: body.reason?.trim()
            ? `${profile.notes ? `${profile.notes}\n` : ''}[${clientStatus === 'INACTIVE' ? 'Inativado' : 'Reativado'} no Financeiro em ${formatDateBR(todayFortaleza())}: ${body.reason.trim()}]`
            : profile.notes,
        },
      });
    } else if (contact) {
      profile = await this.prisma.clientProfile.create({
        data: {
          tenantId,
          contactId: contact.id,
          token: randomUUID(),
          status: 'COMPLETE',
          clientStatus,
          source: 'CRM',
          name: contact.name,
          email: contact.email,
          phone: contact.phone,
          notes: body.reason?.trim()
            ? `[${clientStatus === 'INACTIVE' ? 'Inativado' : 'Reativado'} no Financeiro em ${formatDateBR(todayFortaleza())}: ${body.reason.trim()}]`
            : null,
        },
      });
    }

    if (!body.active && contact) {
      const notices = await this.prisma.billingNotice.findMany({
        where: { tenantId, contactId: contact.id, status: { in: ACTIVE_NOTICE_STATUSES } },
      });
      for (const notice of notices) await this.pauseNoticeRow(notice, 'inactive');
    }

    return {
      ok: true,
      profileId: profile?.id ?? null,
      contactId: contact?.id ?? profile?.contactId ?? null,
      clientStatus,
    };
  }

  /**
   * Cancela lançamento manual velho sem fingir recebimento. Preserva o
   * lançamento como CANCELLED, com motivo na descrição, e para avisos da régua
   * que incluíam essa cobrança. Cobrança do Asaas é bloqueada aqui.
   */
  async cancelManualEntry(tenantId: string, entryId: string, body: { reason?: string }) {
    const reason = body?.reason?.trim();
    if (!reason) throw new BadRequestException('Informe o motivo do cancelamento do lançamento.');
    const entry = await this.prisma.financialEntry.findFirst({ where: { id: entryId, tenantId } });
    if (!entry) throw new NotFoundException('Lançamento não encontrado.');
    const block = manualEntryCancellationBlock(entry);
    if (block) throw new UnprocessableEntityException(block);

    const updated = await this.prisma.financialEntry.update({
      where: { id: entry.id },
      data: {
        status: 'CANCELLED',
        paidAt: null,
        paymentMethod: null,
        description: cancelledEntryDescription(entry.description, reason, todayFortaleza()),
      },
    });
    await this.settleNoticesForEntries(tenantId, [entry.id], 'entry_cancelled');
    return {
      ok: true,
      entry: { ...serializeEntry(updated), clientName: updated.clientName },
      message: 'Lançamento cancelado sem marcar como recebido. Ele sai de aberto, vencido, fila de ação e régua, e fica no histórico do cliente.',
    };
  }

  // ─── Baixa em dinheiro ────────────────────────────────────────────────────

  async cashReceipt(tenantId: string, entryId: string, body: { paidAt?: string; value?: number }) {
    const entry = await this.prisma.financialEntry.findFirst({ where: { id: entryId, tenantId } });
    if (!entry) throw new NotFoundException('Lançamento não encontrado.');
    if (entry.status === 'PAID') throw new UnprocessableEntityException('Cobrança já está paga.');
    if (entry.status === 'CANCELLED') throw new UnprocessableEntityException('Cobrança cancelada não recebe baixa.');

    const paidDay = body?.paidAt ? dateToYmd(body.paidAt) : todayFortaleza();
    if (!paidDay || !isYmd(paidDay)) throw new BadRequestException('paidAt precisa ser YYYY-MM-DD.');
    const value = body?.value ?? entry.value;
    if (!(value > 0)) throw new BadRequestException('value precisa ser maior que zero.');

    let warning: string | null = null;
    if (entry.asaasPaymentId) {
      try {
        await this.asaas.receiveInCash(entry.asaasPaymentId, {
          paymentDate: paidDay,
          value,
          notifyCustomer: false,
        });
      } catch (err: any) {
        throw new UnprocessableEntityException(`Asaas recusou a baixa em dinheiro: ${err.message}`);
      }
      // Ressincroniza para o lançamento refletir o Asaas (status, data, forma de pagamento).
      await this.asaasSync.syncPaymentById(entry.asaasPaymentId).catch(async (err) => {
        warning = `Baixa registrada no Asaas, mas a ressincronização falhou: ${err.message}`;
        await this.prisma.financialEntry.update({
          where: { id: entry.id },
          data: { status: 'PAID', paidAt: ymdToDate(paidDay), paymentMethod: 'CASH' },
        });
      });
    } else {
      await this.prisma.financialEntry.update({
        where: { id: entry.id },
        data: { status: 'PAID', paidAt: ymdToDate(paidDay), paymentMethod: 'CASH', value },
      });
    }

    await this.settleNoticesForEntries(tenantId, [entry.id], 'paid');
    const updated = await this.prisma.financialEntry.findUnique({ where: { id: entry.id } });
    return { ok: true, entry: { ...serializeEntry(updated!), clientName: updated!.clientName }, warning };
  }

  // ─── Paradas da régua: pagamento e resposta ───────────────────────────────

  @OnEvent('financial.entries_settled', { async: true })
  async onEntriesSettled(e: { tenantId: string; entryIds: string[]; reason: string }) {
    try {
      await this.settleNoticesForEntries(e.tenantId, e.entryIds, e.reason);
    } catch (err: any) {
      this.logger.warn(`Falha ao parar a régua após pagamento: ${err.message}`);
    }
  }

  /** Vencimento mudou no Asaas: aviso montado com a data antiga não vale mais. */
  @OnEvent('financial.entries_rescheduled', { async: true })
  async onEntriesRescheduled(e: { tenantId: string; entryIds: string[] }) {
    try {
      const notices = await this.prisma.billingNotice.findMany({
        where: { tenantId: e.tenantId, status: { in: ACTIVE_NOTICE_STATUSES }, entryIds: { hasSome: e.entryIds } },
      });
      for (const notice of notices) await this.pauseNoticeRow(notice, 'rescheduled');
      if (notices.length) await this.refresh(e.tenantId).catch(() => {});
    } catch (err: any) {
      this.logger.warn(`Falha ao refazer a régua após troca de vencimento: ${err.message}`);
    }
  }

  /**
   * Cobrança paga/cancelada para a régua. Se o aviso juntava outras cobranças ainda
   * abertas, ele só perde a paga e volta para aprovação com o valor novo.
   */
  async settleNoticesForEntries(tenantId: string, entryIds: string[], reason: string) {
    if (!entryIds.length) return;
    const notices = await this.prisma.billingNotice.findMany({
      where: { tenantId, status: { in: ACTIVE_NOTICE_STATUSES }, entryIds: { hasSome: entryIds } },
    });
    for (const notice of notices) {
      const entries = await this.prisma.financialEntry.findMany({ where: { id: { in: notice.entryIds } } });
      const open = entries.filter(isOpenEntry);
      if (!open.length) {
        await this.pauseNoticeRow(notice, reason);
      } else if (open.length !== notice.entryIds.length) {
        await this.prisma.billingNotice.update({
          where: { id: notice.id },
          data: {
            entryIds: open.map((e) => e.id),
            amount: round2(open.reduce((s, e) => s + e.value, 0)),
            ...(notice.status === 'APPROVED' ? { status: 'PENDING_APPROVAL', approvedAt: null } : {}),
          },
        });
      }
    }
  }

  /**
   * Cliente respondeu depois do aviso: régua pausa, IA não assume, conversa cai para
   * humano do financeiro com aviso interno. Nunca liga IA nem bot.
   */
  @OnEvent('whatsapp.inbound', { async: true })
  async onWhatsAppInbound(e: { tenantId: string; contactId: string; conversationId: string }) {
    try {
      const contact = await this.prisma.contact.findFirst({
        where: { id: e.contactId, tenantId: e.tenantId },
        select: { id: true, name: true, phone: true },
      });
      if (!contact) return;
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const phones = contact.phone ? phoneVariants(contact.phone) : [];
      const sent = await this.prisma.billingNotice.findFirst({
        where: {
          tenantId: e.tenantId,
          status: 'SENT',
          sentAt: { gte: since },
          OR: [{ contactId: contact.id }, ...(phones.length ? [{ phone: { in: phones } }] : [])],
        },
        orderBy: { sentAt: 'desc' },
      });
      if (!sent) return;
      const entries = await this.prisma.financialEntry.findMany({ where: { id: { in: sent.entryIds } } });
      if (!entries.some(isOpenEntry)) return; // já pagou: sequência já parou pelo pagamento

      const now = new Date();
      await this.prisma.billingNotice.update({
        where: { id: sent.id },
        data: { status: 'REPLIED', repliedAt: now, conversationId: e.conversationId, contactId: contact.id },
      });
      const others = await this.prisma.billingNotice.findMany({
        where: { tenantId: e.tenantId, clientKey: sent.clientKey, status: { in: ACTIVE_NOTICE_STATUSES } },
      });
      for (const notice of others) await this.pauseNoticeRow(notice, 'replied');
      if (sent.contractIds.length) {
        await this.prisma.contract.updateMany({
          where: { id: { in: sent.contractIds }, tenantId: e.tenantId },
          data: {
            billingPaused: true,
            billingPauseReason: 'Cliente respondeu ao aviso de cobrança',
            billingPausedAt: now,
          },
        });
      }
      await this.disableAiAndBots(e.tenantId, contact.id, e.conversationId);
      await this.notify.send(e.tenantId, 'billing', {
        title: 'Cliente respondeu à cobrança',
        body: `${sent.recipientName ?? contact.name}: régua pausada, conversa com o financeiro (IA desligada).`,
        url: `/dashboard/conversas?conv=${e.conversationId}`,
        tag: `billing-reply-${sent.id}`,
        once: `billing-reply:${sent.id}`,
      });
    } catch (err: any) {
      this.logger.warn(`Falha ao tratar resposta à cobrança: ${err.message}`);
    }
  }

  // ─── Página do cliente/contato ────────────────────────────────────────────

  async contactSummary(tenantId: string, contactId: string) {
    await this.asaasSync.ensureFresh().catch(() => {});
    const contact = await this.prisma.contact.findFirst({ where: { id: contactId, tenantId } });
    if (!contact) throw new NotFoundException('Contato não encontrado.');
    const today = todayFortaleza();

    const [allContracts, profiles] = await Promise.all([
      this.prisma.contract.findMany({
        where: { tenantId },
        orderBy: [{ status: 'asc' }, { clientName: 'asc' }],
      }),
      this.prisma.clientProfile.findMany({
        where: { tenantId },
        select: { id: true, contactId: true, clientStatus: true, name: true, brand: true, email: true, phone: true },
      }),
    ]);
    // Vinculados ao contato + sem vínculo com telefone/e-mail normalizados iguais.
    const contracts = allContracts.filter((c) => contractMatchesContact(c, contact));
    // Ficha do cliente também define o lifecycle (ativa sem contrato continua cliente).
    const profile =
      profiles.find((p) => p.contactId === contact.id) ??
      profiles.find(
        (p) =>
          !p.contactId &&
          ((normalizeBrPhone(p.phone) && normalizeBrPhone(p.phone) === normalizeBrPhone(contact.phone)) ||
            (!!p.email && !!contact.email && p.email.trim().toLowerCase() === contact.email.trim().toLowerCase())),
      ) ??
      null;
    const lifecycle = classifyLifecycle(contracts, profile?.clientStatus);
    const contractIds = contracts.map((c) => c.id);

    const entries = await this.prisma.financialEntry.findMany({
      where: {
        tenantId,
        status: { not: 'CANCELLED' },
        OR: [
          ...(contractIds.length ? [{ contractId: { in: contractIds } }] : []),
          // Cobrança avulsa no nome do contato (sem contrato): aparece como alerta.
          { contractId: null },
        ],
      },
      orderBy: { dueDate: 'desc' },
      take: 200,
    });
    const contactEntries = entries.filter(
      (e) => (e.contractId && contractIds.includes(e.contractId)) || normalizeName(e.clientName) === normalizeName(contact.name),
    );

    const clientKeys = [...new Set(contracts.map((c) => clientKeyOf(c)))];
    const notices = await this.prisma.billingNotice.findMany({
      where: {
        tenantId,
        OR: [
          { contactId: contact.id },
          ...(clientKeys.length ? [{ clientKey: { in: clientKeys } }] : []),
          ...(contactEntries.length ? [{ entryIds: { hasSome: contactEntries.map((e) => e.id) } }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const open = contactEntries.filter(isOpenEntry);
    const overdue = open.filter((e) => (dateToYmd(e.dueDate) ?? '') < today);
    const upcoming = open.filter((e) => (dateToYmd(e.dueDate) ?? '') >= today);
    const nextDue = [...open].sort((a, b) => (dateToYmd(a.dueDate) ?? '').localeCompare(dateToYmd(b.dueDate) ?? ''))[0];
    const activeContracts = contracts.filter(isContractActive);
    const billingPaused =
      (activeContracts.length ? activeContracts : contracts).length > 0 &&
      (activeContracts.length ? activeContracts : contracts).every((c) => c.billingPaused);

    const replied = notices.find((n) => n.status === 'REPLIED' && open.length > 0);
    const human = notices.find((n) => n.status === 'HUMAN');
    const pending = notices.find((n) => n.status === 'PENDING_APPROVAL');
    const approved = notices.find((n) => n.status === 'APPROVED');
    const looseOpen = open.filter((e) => !e.contractId);
    let nextAction: { kind: string; label: string; dueAt: string; noticeId?: string } | null = null;
    if (replied) {
      nextAction = { kind: 'REPLIED', label: 'Cliente respondeu: atender no financeiro, régua pausada', dueAt: replied.repliedAt?.toISOString() ?? new Date().toISOString(), noticeId: replied.id };
    } else if (human) {
      nextAction = { kind: 'HUMAN', label: 'Cinco dias úteis sem pagar: conversa humana, sem novo aviso automático', dueAt: human.scheduledFor.toISOString(), noticeId: human.id };
    } else if (approved) {
      nextAction = { kind: 'SEND_NOTICE', label: 'Aviso aprovado, pronto para enviar', dueAt: approved.scheduledFor.toISOString(), noticeId: approved.id };
    } else if (pending) {
      nextAction = { kind: 'APPROVE_NOTICE', label: 'Aviso da régua aguardando aprovação', dueAt: pending.scheduledFor.toISOString(), noticeId: pending.id };
    } else if (lifecycle === 'LEAD' && looseOpen.length) {
      nextAction = { kind: 'UNLINKED_CHARGE', label: 'Cobrança avulsa sem contrato vinculado: conferir antes de cobrar', dueAt: nineAmFortaleza(today).toISOString() };
    } else if (lifecycle === 'ACTIVE_CLIENT' && !activeContracts.length) {
      nextAction = { kind: 'CREATE_CONTRACT', label: 'Cliente ativo sem contrato: cadastrar contrato ou inativar o cadastro', dueAt: nineAmFortaleza(today).toISOString() };
    } else if (lifecycle === 'INACTIVE_CLIENT' && open.length) {
      nextAction = { kind: 'INACTIVE_EXCEPTION', label: 'Cliente inativo com cobrança em aberto: decidir com humano', dueAt: nineAmFortaleza(today).toISOString() };
    } else if (billingPaused && open.length) {
      nextAction = { kind: 'PAUSED', label: 'Régua pausada', dueAt: nineAmFortaleza(today).toISOString() };
    } else if (overdue.length) {
      nextAction = { kind: 'GENERATE_NOTICE', label: 'Cobrança vencida em aberto: atualizar a fila do Financeiro', dueAt: nineAmFortaleza(today).toISOString() };
    } else if (nextDue) {
      const schedule = scheduleForDueDate(dateToYmd(nextDue.dueDate)!);
      const upcomingStage = schedule.stages.find((s) => s.date > today);
      nextAction = {
        kind: 'WAIT_NOTICE',
        label: 'Próximo aviso da régua programado',
        dueAt: (upcomingStage?.scheduledFor ?? nineAmFortaleza(dateToYmd(nextDue.dueDate)!)).toISOString(),
      };
    }

    const conversation = await this.prisma.conversation.findFirst({
      where: { tenantId, contactId: contact.id, channel: 'WHATSAPP' },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, updatedAt: true, assignedTo: true },
    });
    let responsible: string | null = null;
    let conversationOut: { id: string; lastInteractionAt: string; aiActive: boolean } | null = null;
    if (conversation) {
      const [lastMessage, ai, assignee] = await Promise.all([
        this.prisma.message.findFirst({
          where: { conversationId: conversation.id },
          orderBy: { sentAt: 'desc' },
          select: { sentAt: true },
        }),
        this.prisma.aiConversation.findUnique({
          where: { conversationId: conversation.id },
          select: { active: true },
        }),
        conversation.assignedTo
          ? this.prisma.user.findFirst({ where: { id: conversation.assignedTo, tenantId }, select: { name: true } })
          : Promise.resolve(null),
      ]);
      responsible = assignee?.name ?? null;
      conversationOut = {
        id: conversation.id,
        lastInteractionAt: (lastMessage?.sentAt ?? conversation.updatedAt).toISOString(),
        aiActive: !!ai?.active,
      };
    }

    return {
      contactId: contact.id,
      lifecycle,
      clientProfile: profile ? { id: profile.id, clientStatus: profile.clientStatus } : null,
      responsible,
      contracts: contracts.map((c) => ({
        ...this.contractSummary(c),
        clientName: c.clientName,
        startsAt: dateToYmd(c.startsAt),
        endsAt: dateToYmd(c.endsAt),
      })),
      entries: contactEntries.map((e) => ({ ...serializeEntry(e), clientName: e.clientName })),
      notices: notices.map(serializeNotice),
      billingPaused,
      nextAction,
      totals: {
        contracted: round2(activeContracts.reduce((s, c) => s + c.monthlyValue, 0)),
        open: round2(open.reduce((s, e) => s + e.value, 0)),
        overdue: round2(overdue.reduce((s, e) => s + e.value, 0)),
        upcoming: round2(upcoming.reduce((s, e) => s + e.value, 0)),
        received: round2(contactEntries.filter((e) => e.status === 'PAID').reduce((s, e) => s + e.value, 0)),
        nextDueDate: nextDue ? dateToYmd(nextDue.dueDate) : null,
        nextDueValue: nextDue ? round2(nextDue.value) : null,
      },
      conversation: conversationOut,
    };
  }

  // ─── Ajudantes ────────────────────────────────────────────────────────────

  private async pauseNoticeRow(notice: { id: string; tenantId: string; status: string }, reason: string) {
    await this.prisma.billingNotice.update({
      where: { id: notice.id },
      data: { status: 'PAUSED', pausedReason: reason },
    });
    if (notice.status === 'HUMAN') await this.closeHumanTask(notice.tenantId, notice.id);
  }

  private async closeHumanTask(tenantId: string, noticeId: string) {
    await this.prisma.salesTask.updateMany({
      where: { tenantId, ruleKey: `billing:${noticeId}`, status: 'OPEN' },
      data: { status: 'DONE', closedAt: new Date(), closedBy: 'Sistema' },
    });
  }

  /** Trava contra IA e bot: desliga a IA da conversa e assume as sessões do contato. */
  private async disableAiAndBots(tenantId: string, contactId: string, conversationId: string) {
    const now = new Date();
    await this.prisma.aiConversation.updateMany({
      where: { conversationId, tenantId, active: true },
      data: { active: false, stoppedAt: now, stopReason: 'handoff' },
    });
    await this.prisma.automationRun.updateMany({
      where: { tenantId, contactId, status: { in: BOT_ACTIVE_STATUSES } },
      data: { status: 'HANDED_OFF', finishedAt: now, nextRunAt: null, lastError: 'Cobrança do Financeiro assumiu a conversa' },
    });
  }

  private async ensureContact(
    tenantId: string,
    input: { contactId?: string | null; name: string; phone?: string | null; email?: string | null },
  ) {
    if (input.contactId) {
      const byId = await this.prisma.contact.findFirst({ where: { id: input.contactId, tenantId } });
      if (byId) return byId;
    }
    const phone = normalizeBrPhone(input.phone);
    if (phone) {
      const byPhone = await this.prisma.contact.findFirst({
        where: { tenantId, phone: { in: phoneVariants(phone) } },
      });
      if (byPhone) return byPhone;
    }
    if (!phone) throw new UnprocessableEntityException('Telefone de WhatsApp ausente ou inválido.');
    return this.prisma.contact.create({
      data: {
        tenantId,
        name: input.name,
        phone,
        email: input.email ?? null,
        type: 'CLIENT',
        tags: [],
      },
    });
  }

  private async ensureConversation(tenantId: string, contactId: string, phone: string) {
    const existing = await this.prisma.conversation.findFirst({
      where: { tenantId, contactId, channel: 'WHATSAPP' },
      orderBy: { updatedAt: 'desc' },
    });
    if (existing && !(existing.externalId || '').endsWith('@g.us')) return existing;
    return this.prisma.conversation.create({
      data: {
        tenantId,
        contactId,
        channel: 'WHATSAPP',
        status: 'OPEN',
        externalId: `${brDigits(phone)}@s.whatsapp.net`,
      },
    });
  }
}
