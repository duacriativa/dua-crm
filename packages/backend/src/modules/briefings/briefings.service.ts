import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import type { Briefing, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotifyService } from '../notifications/notify.service';
import { appUrl } from '../scheduling/scheduling.service';

export const BRIEFING_SERVICES = ['SOCIAL_MEDIA', 'PAID_TRAFFIC'] as const;
export type BriefingServiceType = (typeof BRIEFING_SERVICES)[number];

const ANSWER_KEYS = new Set([
  'servicos', 'significado_nome', 'redes_sociais', 'loja_fisica', 'loja_fisica_detalhes',
  'loja_virtual', 'loja_virtual_link', 'atacado', 'atacado_detalhes', 'descricao_marca',
  'concorrentes', 'referencias_marca', 'diferenciais', 'estrategias', 'estrategias_impedimento',
  'publico_alvo', 'publico_desejos', 'publico_problemas', 'categorias_produtos', 'preco_ticket',
  'colecoes', 'frequencia_lancamentos', 'identidade_visual', 'percepcao', 'percepcao_descricao',
  'valores', 'datas_importantes', 'meta_90_dias', 'aprovacao', 'espaco_livre',
  'social_tom_voz', 'social_tom_descricao', 'social_objetivos', 'social_expectativas',
  'social_nao_abordar', 'social_quem_aparece', 'social_captacao', 'social_produtos_prioritarios',
  'social_formatos', 'social_referencias', 'social_materiais',
  'trafego_objetivo', 'trafego_verba', 'trafego_historico', 'trafego_site', 'trafego_whatsapp',
  'trafego_regiao', 'trafego_produtos', 'trafego_economia', 'trafego_condicoes', 'trafego_acessos',
  'trafego_ids', 'trafego_restricoes', 'trafego_meta',
]);

const newToken = () => crypto.randomBytes(24).toString('base64url');
/**
 * No ambiente de PR da Railway, PUBLIC_APP_URL vem herdado de produção.
 * O link público precisa apontar para o frontend do mesmo PR, senão o
 * cliente cai em produção, onde a rota ainda não existe.
 */
export function briefingBaseUrl(): string {
  const env = (process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RAILWAY_ENVIRONMENT || '').trim().toLowerCase();
  if (/^[a-z0-9-]+-pr-\d+$/.test(env)) return `https://dua-crm-${env}.up.railway.app`;
  return appUrl();
}
export const briefingUrl = (token: string) => `${briefingBaseUrl()}/briefing/${token}`;

export function cleanServices(input: unknown): BriefingServiceType[] {
  const raw = Array.isArray(input) ? input : [];
  const out = BRIEFING_SERVICES.filter((service) => raw.includes(service));
  if (!out.length) throw new BadRequestException('Escolha pelo menos um serviço: rede social ou tráfego pago.');
  return [...out];
}

function servicesFromAnswers(answers: Record<string, unknown>, fallback: BriefingServiceType[]) {
  const selected = Array.isArray(answers.servicos) ? answers.servicos : [];
  const out: BriefingServiceType[] = [];
  if (selected.includes('Rede social')) out.push('SOCIAL_MEDIA');
  if (selected.includes('Tráfego pago')) out.push('PAID_TRAFFIC');
  return out.length ? out : fallback;
}

/** Aceita só as perguntas aprovadas, corta tamanhos e descarta qualquer campo de senha. */
export function cleanAnswers(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!ANSWER_KEYS.has(key) || /senha|password/i.test(key)) continue;
    if (typeof value === 'string') {
      const text = value.trim().slice(0, 5000);
      if (text) out[key] = text;
    } else if (Array.isArray(value)) {
      const items = value.slice(0, 30).flatMap((item): (string | { handle: string; confirmed: boolean })[] => {
        if (typeof item === 'string') {
          const text = item.trim().slice(0, 160);
          return text ? [text] : [];
        }
        if (item && typeof item === 'object' && typeof (item as any).handle === 'string') {
          const handle = String((item as any).handle).replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 30).toLowerCase();
          return handle ? [{ handle, confirmed: (item as any).confirmed === true }] : [];
        }
        return [];
      });
      if (items.length) out[key] = items;
    }
  }
  return out;
}

function linkMessage(name: string | null, brand: string | null, token: string) {
  const first = (name || '').trim().split(/\s+/)[0];
  return `Oi${first ? `, ${first}` : ''}! Seja muito bem-vinda(o) à Dua Criativa 💚\n\n`
    + `Para a gente começar o trabalho${brand ? ` da ${brand}` : ''} com direção, preenche esse briefing rapidinho? `
    + `Ele salva o rascunho, então você pode parar e continuar depois pelo mesmo link:\n`
    + briefingUrl(token);
}

@Injectable()
export class BriefingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notify: NotifyService,
  ) {}

  private async byToken(token: string) {
    const briefing = await this.prisma.briefing.findUnique({
      where: { token: String(token || '') },
      include: {
        contact: { select: { id: true, name: true, phone: true, email: true, instagramHandle: true, notes: true } },
        clientProfile: true,
        contract: { select: { id: true, clientName: true, serviceType: true } },
      },
    });
    if (!briefing) throw new NotFoundException('Link de briefing não encontrado.');
    return briefing;
  }

  private decorate<T extends Briefing & { contact?: any; clientProfile?: any }>(briefing: T) {
    const name = briefing.clientProfile?.name || briefing.contact?.name || null;
    const brand = briefing.clientProfile?.brand || null;
    return {
      ...briefing,
      url: briefingUrl(briefing.token),
      message: linkMessage(name, brand, briefing.token),
      phone: briefing.clientProfile?.phone || briefing.contact?.phone || null,
    };
  }

  async publicView(token: string) {
    const briefing = await this.byToken(token);
    const profile = briefing.clientProfile;
    const contact = briefing.contact;
    return {
      status: briefing.status,
      services: briefing.services,
      answers: briefing.answers ?? {},
      submittedAt: briefing.submittedAt,
      prefill: {
        name: profile?.name || contact?.name || '',
        brand: profile?.brand || '',
        email: profile?.email || contact?.email || '',
        phone: profile?.phone || contact?.phone || '',
        instagram: profile?.instagram || contact?.instagramHandle || '',
        city: profile?.city || '',
        state: profile?.state || '',
        story: profile?.story || '',
      },
    };
  }

  async savePublic(token: string, body: any, complete: boolean) {
    const briefing = await this.byToken(token);
    const answers = cleanAnswers(body?.answers ?? body);
    const currentServices = cleanServices(briefing.services);
    const services = servicesFromAnswers(answers, currentServices);
    const firstCompletion = complete && briefing.status !== 'COMPLETE';

    const saved = await this.prisma.briefing.update({
      where: { id: briefing.id },
      data: {
        services: services as unknown as Prisma.InputJsonValue,
        answers: answers as Prisma.InputJsonValue,
        ...(complete ? { status: 'COMPLETE', submittedAt: new Date() } : {}),
      },
      include: {
        contact: { select: { id: true, name: true, phone: true } },
        clientProfile: { select: { id: true, name: true, brand: true, phone: true } },
      },
    });

    if (complete) {
      const contactId = briefing.contactId || briefing.clientProfile?.contactId;
      if (contactId) {
        await this.prisma.activity.create({
          data: {
            tenantId: briefing.tenantId,
            contactId,
            type: 'NOTE',
            authorName: 'Briefing',
            content: firstCompletion ? '📋 Cliente preencheu o briefing de social e tráfego.' : '📋 Cliente atualizou o briefing de social e tráfego.',
          },
        }).catch(() => {});
      }
      const label = saved.clientProfile?.brand || saved.clientProfile?.name || saved.contact?.name || 'Cliente';
      this.notify.send(briefing.tenantId, 'briefing', {
        title: firstCompletion ? 'Briefing preenchido' : 'Briefing atualizado',
        body: label,
        url: `/dashboard/briefings?id=${saved.id}`,
        tag: `briefing-${saved.id}`,
      });
    }
    return { ok: true, status: saved.status, submittedAt: saved.submittedAt };
  }

  async list(tenantId: string) {
    const rows = await this.prisma.briefing.findMany({
      where: { tenantId },
      orderBy: [{ updatedAt: 'desc' }],
      include: {
        contact: { select: { id: true, name: true, phone: true, email: true, instagramHandle: true } },
        clientProfile: { select: { id: true, name: true, brand: true, phone: true, email: true, instagram: true, contactId: true } },
        contract: { select: { id: true, clientName: true, serviceType: true } },
      },
    });
    return rows.map((row) => this.decorate(row as any));
  }

  async get(tenantId: string, id: string) {
    const briefing = await this.prisma.briefing.findFirst({
      where: { id, tenantId },
      include: {
        contact: { select: { id: true, name: true, phone: true, email: true, instagramHandle: true } },
        clientProfile: true,
        contract: { select: { id: true, clientName: true, serviceType: true } },
      },
    });
    if (!briefing) throw new NotFoundException('Briefing não encontrado.');
    return this.decorate(briefing as any);
  }

  async create(tenantId: string, body: any) {
    const services = cleanServices(body?.services);
    const contactId = body?.contactId ? String(body.contactId) : null;
    const clientProfileId = body?.clientProfileId ? String(body.clientProfileId) : null;
    const contractId = body?.contractId ? String(body.contractId) : null;

    const [contact, clientProfile, contract] = await Promise.all([
      contactId ? this.prisma.contact.findFirst({ where: { id: contactId, tenantId } }) : null,
      clientProfileId ? this.prisma.clientProfile.findFirst({ where: { id: clientProfileId, tenantId } }) : null,
      contractId ? this.prisma.contract.findFirst({ where: { id: contractId, tenantId } }) : null,
    ]);
    if (contactId && !contact) throw new NotFoundException('Contato não encontrado.');
    if (clientProfileId && !clientProfile) throw new NotFoundException('Cadastro não encontrado.');
    if (contractId && !contract) throw new NotFoundException('Contrato não encontrado.');
    if (!contact && !clientProfile && !contract) {
      throw new BadRequestException('Escolha um cliente, cadastro ou contrato para gerar o briefing.');
    }
    if (clientProfile?.tenantId && clientProfile.tenantId !== tenantId) throw new NotFoundException('Cadastro não encontrado.');

    const resolvedContactId = contact?.id || clientProfile?.contactId || contract?.contactId || null;
    const answers: Record<string, unknown> = {
      servicos: services.map((service) => service === 'SOCIAL_MEDIA' ? 'Rede social' : 'Tráfego pago'),
    };
    if (clientProfile?.instagram || contact?.instagramHandle) {
      answers.redes_sociais = `Instagram: @${clientProfile?.instagram || contact?.instagramHandle}`;
    }
    if (clientProfile?.story) answers.descricao_marca = clientProfile.story;

    const created = await this.prisma.briefing.create({
      data: {
        tenantId,
        contactId: resolvedContactId,
        clientProfileId: clientProfile?.id || null,
        contractId: contract?.id || null,
        token: newToken(),
        services: services as unknown as Prisma.InputJsonValue,
        answers: answers as Prisma.InputJsonValue,
      },
      include: {
        contact: { select: { id: true, name: true, phone: true } },
        clientProfile: { select: { id: true, name: true, brand: true, phone: true } },
        contract: { select: { id: true, clientName: true, serviceType: true } },
      },
    });
    return this.decorate(created as any);
  }

  async update(tenantId: string, id: string, body: any) {
    const briefing = await this.prisma.briefing.findFirst({ where: { id, tenantId } });
    if (!briefing) throw new NotFoundException('Briefing não encontrado.');
    const data: Prisma.BriefingUncheckedUpdateInput = {};
    if (body?.status !== undefined) {
      if (!['PENDING', 'COMPLETE'].includes(body.status)) throw new BadRequestException('Status inválido.');
      data.status = body.status;
      if (body.status === 'COMPLETE' && !briefing.submittedAt) data.submittedAt = new Date();
    }
    if (body?.services !== undefined) data.services = cleanServices(body.services) as unknown as Prisma.InputJsonValue;
    if (body?.answers !== undefined) data.answers = cleanAnswers(body.answers) as Prisma.InputJsonValue;
    if (body?.linkSent) data.linkSentAt = new Date();
    const saved = await this.prisma.briefing.update({
      where: { id },
      data,
      include: {
        contact: { select: { id: true, name: true, phone: true } },
        clientProfile: { select: { id: true, name: true, brand: true, phone: true } },
        contract: { select: { id: true, clientName: true, serviceType: true } },
      },
    });
    return this.decorate(saved as any);
  }
}
