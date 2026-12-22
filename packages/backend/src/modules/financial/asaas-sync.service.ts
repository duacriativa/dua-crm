import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PaymentStatus } from '@prisma/client';
import { AsaasCustomer, AsaasPayment, AsaasService } from '../asaas/asaas.service';
import { PrismaService } from '../../prisma/prisma.service';
import { normalizeName, paymentMethodOf } from './billing-rules';

export { normalizeName };

const SYNC_MS = 6 * 60 * 60 * 1000;

/**
 * YYYY-MM-DD do Asaas → meia-noite UTC. Vencimento é dia civil: a API devolve
 * "YYYY-MM-DD" e ninguém converte fuso, então o dia não volta um na tela.
 * (Registros antigos ao meio-dia UTC leem o mesmo dia.)
 */
function asaasDate(d?: string | null) {
  return d ? new Date(`${d.slice(0, 10)}T00:00:00.000Z`) : null;
}

function ymd(d: Date) {
  return d.toISOString().slice(0, 10);
}

function mapStatus(p: AsaasPayment): PaymentStatus {
  if (p.deleted || p.status === 'REFUNDED' || p.status === 'REFUND_REQUESTED') return 'CANCELLED';
  if (p.status === 'RECEIVED' || p.status === 'CONFIRMED' || p.status === 'RECEIVED_IN_CASH') return 'PAID';
  if (p.status === 'OVERDUE') return 'OVERDUE';
  return 'PENDING';
}

/**
 * Toda cobrança do Asaas vira um FinancialEntry do contrato ligado ao cliente do Asaas
 * (Contract.asaasCustomerId). Assim o Financeiro lê só do banco e qualquer mês fica no histórico.
 * Entradas: webhook (na hora), varredura a cada 6h (mês passado → mês que vem) e o botão Sincronizar.
 */
@Injectable()
export class AsaasSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AsaasSyncService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastSyncAt = 0;

  constructor(
    private readonly asaas: AsaasService,
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {}

  onModuleInit() {
    if (!process.env.ASAAS_API_KEY) return;
    setTimeout(() => this.syncDefaultRange().catch(() => {}), 3 * 60 * 1000).unref();
    this.timer = setInterval(() => this.syncDefaultRange().catch(() => {}), SYNC_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Do 1º dia de N meses atrás até o fim de daqui a 2 meses (pega o vencimento de fevereiro já em dezembro). */
  async syncDefaultRange(monthsBack = 1) {
    const now = new Date();
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1));
    const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, 0));
    return this.syncRange(ymd(from), ymd(to));
  }

  /**
   * Garante leitura fresca do Asaas antes de montar a fila/régua: se a última
   * varredura tem mais de 5 minutos, roda uma agora (com teto de espera) para
   * troca de vencimento feita no Asaas aparecer sem sincronizar cliente a cliente.
   * Falha ou demora não bloqueia a tela: ela abre com o que já está no banco.
   */
  async ensureFresh(maxAgeMs = 5 * 60 * 1000) {
    if (!process.env.ASAAS_API_KEY || this.running) return;
    if (Date.now() - this.lastSyncAt < maxAgeMs) return;
    await Promise.race([
      this.syncDefaultRange(2).catch((err) => this.logger.warn(`ensureFresh: ${err.message}`)),
      new Promise((resolve) => setTimeout(resolve, 6000).unref()),
    ]);
  }

  async syncRange(from: string, to: string) {
    if (this.running) return { skipped: true, synced: 0, unlinked: 0 };
    this.running = true;
    try {
      const payments = await this.asaas.getPaymentsByDueRange(from, to);
      let synced = 0;
      let unlinked = 0;
      for (const p of payments) {
        if (await this.upsertPayment(p)) synced++;
        else unlinked++;
      }
      this.lastSyncAt = Date.now();
      this.logger.log(`Asaas sync ${from}..${to}: ${synced} lançadas (inclui órfãs sem contrato), ${unlinked} não lançadas`);
      return { skipped: false, synced, unlinked };
    } catch (err: any) {
      this.logger.error('Asaas sync falhou: ' + err.message);
      throw err;
    } finally {
      this.running = false;
    }
  }

  /** Webhook: busca a cobrança na API (não confia no corpo recebido) e grava. */
  async syncPaymentById(id: string) {
    const payment = await this.asaas.getPayment(id);
    return this.upsertPayment(payment);
  }

  /** Todas as cobranças de um cliente, ex.: logo depois de vincular o contrato. */
  async syncCustomer(customerId: string) {
    const res = await this.asaas.getPaymentsByCustomer(customerId);
    for (const p of res.data || []) await this.upsertPayment(p);
  }

  /**
   * Grava a cobrança no contrato certo. Sem contrato vinculado, guarda como
   * lançamento órfão (contractId null) para aparecer nas inconsistências da fila,
   * desde que o tenant seja inequívoco: lançamento já existente ou um único tenant
   * no banco. Em multi-tenant sem lançamento prévio, não inventa dono: a fila
   * expõe a cobrança pela consulta do período ao Asaas. Cobrança do Plano 90 Dias
   * é venda de produto, não mensalidade: nunca vira órfã.
   */
  async upsertPayment(p: AsaasPayment): Promise<boolean> {
    if (!p?.id) return false;
    const existing = await this.prisma.financialEntry.findUnique({ where: { asaasPaymentId: p.id } });

    // Sempre recalcula: o resultado não pode depender da ordem em que os contratos foram vinculados
    const contract = await this.pickContract(p);
    if (!contract) return this.upsertOrphan(p, existing);

    const status = mapStatus(p);
    const data = {
      tenantId: contract.tenantId,
      contractId: contract.id,
      asaasCustomerId: p.customer ?? contract.asaasCustomerId,
      invoiceUrl: p.invoiceUrl ?? null,
      billingType: p.billingType ?? null,
      paymentMethod: paymentMethodOf(p),
      clientName: contract.clientName,
      description: p.description || 'Mensalidade',
      value: Number(p.value ?? 0),
      status,
      dueDate: asaasDate(p.dueDate) ?? new Date(),
      paidAt: status === 'PAID' ? asaasDate(p.clientPaymentDate || p.paymentDate || p.confirmedDate) ?? new Date() : null,
    };
    const entry = await this.prisma.financialEntry.upsert({
      where: { asaasPaymentId: p.id },
      create: { ...data, asaasPaymentId: p.id },
      update: data,
    });
    // Dia combinado ainda vazio: aprende do vencimento da cobrança (depois só muda na tela).
    if (!contract.dueDay && p.dueDate) {
      const day = Number(p.dueDate.slice(8, 10));
      if (day >= 1 && day <= 31) {
        await this.prisma.contract.update({ where: { id: contract.id }, data: { dueDay: day } }).catch(() => {});
      }
    }
    // Vencimento trocado no Asaas: aviso montado com a data antiga é refeito.
    if (existing && existing.dueDate && data.dueDate && ymd(existing.dueDate) !== ymd(data.dueDate) && status !== 'PAID' && status !== 'CANCELLED') {
      this.events.emit('financial.entries_rescheduled', { tenantId: contract.tenantId, entryIds: [entry.id] });
    }
    // Pagou (ou cancelou): a régua para na hora, sem esperar o próximo refresh.
    if (status === 'PAID' || status === 'CANCELLED') {
      this.events.emit('financial.entries_settled', {
        tenantId: contract.tenantId,
        entryIds: [entry.id],
        reason: status === 'PAID' ? 'paid' : 'cancelled',
      });
    }
    return true;
  }

  private async upsertOrphan(
    p: AsaasPayment,
    existing: { id: string; tenantId: string; contractId: string | null; clientName: string; dueDate: Date } | null,
  ): Promise<boolean> {
    const planOrder = await this.prisma.planOrder.findFirst({
      where: {
        OR: [{ asaasPaymentId: p.id }, ...(p.externalReference ? [{ id: p.externalReference }] : [])],
      },
      select: { id: true },
    });
    if (planOrder) {
      if (existing && !existing.contractId) {
        await this.prisma.financialEntry.delete({ where: { id: existing.id } });
      }
      return false;
    }

    let tenantId = existing?.tenantId ?? null;
    if (!tenantId) {
      const tenants = await this.prisma.tenant.findMany({ select: { id: true }, take: 2 });
      if (tenants.length !== 1) return false; // multi-tenant: não inventa dono
      tenantId = tenants[0].id;
    }

    const status = mapStatus(p);
    let clientName = existing && existing.clientName !== p.customer ? existing.clientName : null;
    if (!clientName) {
      clientName = await this.asaas
        .getCustomer(p.customer)
        .then((c) => c.name)
        .catch(() => p.customer);
    }
    const data = {
      tenantId,
      contractId: null,
      asaasCustomerId: p.customer ?? null,
      invoiceUrl: p.invoiceUrl ?? null,
      billingType: p.billingType ?? null,
      paymentMethod: paymentMethodOf(p),
      clientName,
      description: p.description || 'Mensalidade',
      value: Number(p.value ?? 0),
      status,
      dueDate: asaasDate(p.dueDate) ?? new Date(),
      paidAt: status === 'PAID' ? asaasDate(p.clientPaymentDate || p.paymentDate || p.confirmedDate) ?? new Date() : null,
    };
    const entry = await this.prisma.financialEntry.upsert({
      where: { asaasPaymentId: p.id },
      create: { ...data, asaasPaymentId: p.id },
      update: data,
    });
    if (existing && existing.dueDate && data.dueDate && ymd(existing.dueDate) !== ymd(data.dueDate) && status !== 'PAID' && status !== 'CANCELLED') {
      this.events.emit('financial.entries_rescheduled', { tenantId, entryIds: [entry.id] });
    }
    if (status === 'PAID' || status === 'CANCELLED') {
      this.events.emit('financial.entries_settled', {
        tenantId,
        entryIds: [entry.id],
        reason: status === 'PAID' ? 'paid' : 'cancelled',
      });
    }
    return true;
  }

  /**
   * Um cliente do Asaas pode ter mais de um contrato (Redes + Anúncios): a cobrança vai para o
   * contrato de mesmo valor (valor original, sem juros); sem empate exato, para o mais próximo.
   */
  private async pickContract(p: AsaasPayment) {
    if (!p.customer) return null;
    const contracts = await this.prisma.contract.findMany({
      where: { asaasCustomerId: p.customer },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    });
    if (contracts.length <= 1) return contracts[0] ?? null;
    const base = Number(p.originalValue ?? p.value ?? 0);
    const dueDay = p.dueDate ? Number(p.dueDate.slice(8, 10)) : null;
    // Contrato ativo manda sobre encerrado com valor parecido. Depois: valor
    // exato, dia de vencimento combinado e menor diferença de valor.
    const score = (c: (typeof contracts)[number]) =>
      (c.status === 'ACTIVE' ? 0 : 1000000) +
      (Math.abs(c.monthlyValue - base) < 0.005 ? 0 : 100000) +
      (dueDay && c.dueDay === dueDay ? 0 : 10000) +
      Math.abs(c.monthlyValue - base);
    return contracts.reduce((best, c) => (score(c) < score(best) ? c : best));
  }

  /** Contratos com o cliente do Asaas vinculado (ou sugerido pelo nome) e a lista de clientes do Asaas. */
  async getLinks(tenantId: string) {
    const [contracts, customers] = await Promise.all([
      this.prisma.contract.findMany({
        where: { tenantId, status: 'ACTIVE' },
        orderBy: [{ clientName: 'asc' }, { serviceType: 'asc' }],
        select: { id: true, clientName: true, serviceType: true, monthlyValue: true, asaasCustomerId: true, notes: true },
      }),
      this.asaas.getAllCustomers(),
    ]);

    const byKey = new Map<string, AsaasCustomer>();
    for (const c of customers) {
      const key = normalizeName(c.name);
      if (key) byKey.set(key, c);
    }
    const suggest = (names: string[]) => {
      for (const name of names) {
        const target = normalizeName(name);
        if (target.length < 3) continue;
        if (byKey.has(target)) return byKey.get(target)!;
        let best: { key: string; c: AsaasCustomer } | null = null;
        for (const [key, c] of byKey) {
          if (key.length < 3) continue;
          if (key.includes(target) || target.includes(key)) {
            if (!best || key.length > best.key.length) best = { key, c };
          }
        }
        if (best) return best.c;
      }
      return null;
    };

    return {
      customers: customers
        .map((c) => ({ id: c.id, name: c.name, cpfCnpj: c.cpfCnpj ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      contracts: contracts.map((c) => {
        // "Marca: USE LOVA" nas notas ajuda quando o contrato está no nome da pessoa
        const brand = c.notes?.match(/marca:\s*(.+)/i)?.[1]?.trim();
        const suggestion = c.asaasCustomerId ? null : suggest([c.clientName, ...(brand ? [brand] : [])]);
        return {
          id: c.id,
          clientName: c.clientName,
          serviceType: c.serviceType,
          monthlyValue: c.monthlyValue,
          asaasCustomerId: c.asaasCustomerId,
          suggestedCustomerId: suggestion?.id ?? null,
        };
      }),
    };
  }

  async setLink(tenantId: string, contractId: string, asaasCustomerId: string | null) {
    const contract = await this.prisma.contract.findFirst({ where: { id: contractId, tenantId } });
    if (!contract) throw new Error('Contrato não encontrado');
    const previous = contract.asaasCustomerId;
    await this.prisma.contract.update({ where: { id: contractId }, data: { asaasCustomerId } });

    // Reprocessa as cobranças do cliente antigo e do novo para cada uma cair no contrato certo
    for (const customerId of new Set([previous, asaasCustomerId].filter(Boolean) as string[])) {
      await this.syncCustomer(customerId).catch((err) => this.logger.warn(`syncCustomer ${customerId}: ${err.message}`));
    }
    return { ok: true };
  }
}
