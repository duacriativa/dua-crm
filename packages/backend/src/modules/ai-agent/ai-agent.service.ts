import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AGENT_MODELS, AgentModel, callAgent, recordUsage } from './agent-llm';
import {
  AI_SENDER, AgentConfig, ChannelMode, DEFAULT_CONFIG,
  buildAgentSystem, buildTranscript, configKey, loadAgentConfig, loadKnowledgeText, parseAgentReply,
} from './agent-context';
import { readPage, readSite } from './page-text';
import { GAP_DAYS, recordGap } from './gaps';

const KINDS = ['TEXT', 'QA', 'PAGE', 'SITE'] as const;
const MODES: ChannelMode[] = ['off', 'suggest'];
const TONES = ['proximo', 'profissional', 'descontraido'];

@Injectable()
export class AiAgentService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(tenantId: string) {
    const [config, cred, ig, knowledge, usage, gaps] = await Promise.all([
      loadAgentConfig(this.prisma, tenantId),
      this.prisma.metaCredential.findUnique({ where: { tenantId }, select: { phoneNumberId: true } }),
      this.prisma.instagramAccount.findUnique({ where: { tenantId }, select: { username: true, pageName: true } }),
      this.listKnowledge(tenantId),
      this.monthUsage(tenantId),
      this.listGaps(tenantId),
    ]);
    const channels = [
      { key: 'whatsapp', label: 'WhatsApp', detail: cred ? 'Número oficial conectado' : 'Nenhum número conectado', connected: !!cred, mode: config.channels.whatsapp },
      { key: 'instagram', label: 'Instagram', detail: ig ? `@${ig.username ?? ig.pageName ?? 'conta conectada'}` : 'Nenhuma conta conectada', connected: !!ig, mode: config.channels.instagram },
    ];
    return { config, channels, knowledge, usage, gaps };
  }

  async saveConfig(tenantId: string, body: Partial<AgentConfig>) {
    const current = await loadAgentConfig(this.prisma, tenantId);
    const next: AgentConfig = { ...current };
    if (typeof body.name === 'string') next.name = body.name.trim().slice(0, 40) || DEFAULT_CONFIG.name;
    if (typeof body.tone === 'string' && TONES.includes(body.tone)) next.tone = body.tone;
    if (typeof body.revealAi === 'boolean') next.revealAi = body.revealAi;
    if (typeof body.instructions === 'string') next.instructions = body.instructions.slice(0, 6000);
    if (body.model !== undefined) {
      if (!AGENT_MODELS.includes(body.model)) throw new BadRequestException('Modelo inválido.');
      next.model = body.model;
    }
    if (body.followUp) {
      const f = body.followUp;
      next.followUp = {
        enabled: typeof f.enabled === 'boolean' ? f.enabled : next.followUp.enabled,
        firstMinutes: Number.isFinite(f.firstMinutes) ? Math.min(Math.max(Math.round(f.firstMinutes), 10), 720) : next.followUp.firstMinutes,
        secondHours: Number.isFinite(f.secondHours) ? Math.min(Math.max(Math.round(f.secondHours), 1), 23) : next.followUp.secondHours,
      };
    }
    if (body.channels) {
      for (const k of ['whatsapp', 'instagram'] as const) {
        const m = body.channels[k];
        if (m !== undefined) {
          if (!MODES.includes(m)) throw new BadRequestException('Responder sozinha ainda não está disponível.');
          next.channels[k] = m;
        }
      }
    }
    const key = configKey(tenantId);
    const value = JSON.stringify(next);
    await this.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    return next;
  }

  listKnowledge(tenantId: string) {
    return this.prisma.aiKnowledge.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, kind: true, title: true, url: true, pages: true, status: true, error: true, content: true, createdAt: true, updatedAt: true },
    });
  }

  async addKnowledge(tenantId: string, body: { kind?: string; title?: string; content?: string; url?: string }) {
    const kind = body.kind as (typeof KINDS)[number];
    if (!KINDS.includes(kind)) throw new BadRequestException('Tipo de fonte inválido.');
    if (kind === 'PAGE' || kind === 'SITE') {
      if (!body.url?.trim()) throw new BadRequestException('Informe o endereço.');
      const read = kind === 'PAGE' ? { ...(await readPage(body.url)), pages: 1 } : await readSite(body.url);
      return this.prisma.aiKnowledge.create({
        data: { tenantId, kind, url: read.url, title: body.title?.trim() || read.title, content: read.text, pages: read.pages },
      });
    }
    const title = body.title?.trim();
    const content = body.content?.trim();
    if (!title) throw new BadRequestException(kind === 'QA' ? 'Escreva a pergunta.' : 'Dê um título.');
    if (!content) throw new BadRequestException(kind === 'QA' ? 'Escreva a resposta.' : 'Escreva o texto.');
    return this.prisma.aiKnowledge.create({ data: { tenantId, kind, title: title.slice(0, 300), content: content.slice(0, 50_000) } });
  }

  async updateKnowledge(tenantId: string, id: string, body: { title?: string; content?: string }) {
    const item = await this.prisma.aiKnowledge.findFirst({ where: { id, tenantId } });
    if (!item) throw new NotFoundException('Fonte não encontrada.');
    const data: any = {};
    if (typeof body.title === 'string' && body.title.trim()) data.title = body.title.trim().slice(0, 300);
    if (typeof body.content === 'string' && body.content.trim()) data.content = body.content.trim().slice(0, 50_000);
    return this.prisma.aiKnowledge.update({ where: { id }, data });
  }

  /** Busca a página ou o site de novo. */
  async refreshKnowledge(tenantId: string, id: string) {
    const item = await this.prisma.aiKnowledge.findFirst({ where: { id, tenantId } });
    if (!item) throw new NotFoundException('Fonte não encontrada.');
    if (!item.url || (item.kind !== 'PAGE' && item.kind !== 'SITE')) throw new BadRequestException('Só páginas e sites podem ser atualizados.');
    const read = item.kind === 'PAGE' ? { ...(await readPage(item.url)), pages: 1 } : await readSite(item.url);
    return this.prisma.aiKnowledge.update({ where: { id }, data: { content: read.text, pages: read.pages, status: 'READY', error: null } });
  }

  async removeKnowledge(tenantId: string, id: string) {
    const { count } = await this.prisma.aiKnowledge.deleteMany({ where: { id, tenantId } });
    if (!count) throw new NotFoundException('Fonte não encontrada.');
    return { ok: true };
  }

  /** Conversa de teste: nada é enviado a ninguém. */
  async test(tenantId: string, body: { messages?: { from: 'client' | 'agent'; text: string }[]; config?: Partial<AgentConfig> }) {
    const msgs = (body.messages ?? []).filter((m) => m?.text?.trim()).slice(-30);
    if (!msgs.length || msgs[msgs.length - 1].from !== 'client') throw new BadRequestException('Escreva uma mensagem como cliente.');
    const saved = await loadAgentConfig(this.prisma, tenantId);
    const config = { ...saved, ...(body.config ?? {}), channels: saved.channels };
    const knowledge = await loadKnowledgeText(this.prisma, tenantId);
    const transcript = buildTranscript(
      msgs.map((m) => ({ direction: m.from === 'client' ? 'INBOUND' : 'OUTBOUND', type: 'TEXT', content: m.text, senderName: AI_SENDER })),
      config.name,
    );
    const model: AgentModel = AGENT_MODELS.includes(config.model) ? config.model : saved.model;
    const { text, usage } = await callAgent({
      model,
      system: buildAgentSystem(config, knowledge, { chat: true }),
      prompt: `Conversa até agora:\n${transcript}\n\nEscreva a próxima resposta de ${config.name}. Responda só com o texto dos balões.`,
    });
    await recordUsage(this.prisma, tenantId, 'test', usage);
    const { bubbles, handoff, unknown } = parseAgentReply(text);
    // Também no teste: a pergunta vai para "A IA não soube responder" (dá para ensinar dali)
    const gap = unknown
      ? await recordGap(this.prisma, tenantId, transcript, { contactName: 'Conversa de teste', lastClientMessage: msgs[msgs.length - 1].text })
      : null;
    return { bubbles, handoff, unknown, gap, usage };
  }

  /** Gasto de IA do mês corrente: respostas, tokens e custo. */
  async monthUsage(tenantId: string) {
    const start = new Date();
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    const rows = await this.prisma.aiUsage.groupBy({
      by: ['feature'],
      where: { tenantId, createdAt: { gte: start } },
      _count: { _all: true },
      _sum: { costUsd: true, inputTokens: true, cacheReadTokens: true, cacheWriteTokens: true, outputTokens: true },
    }).catch(() => []);
    let replies = 0;
    let costUsd = 0;
    for (const r of rows) {
      replies += r._count._all;
      costUsd += r._sum.costUsd ?? 0;
    }
    const byFeature = Object.fromEntries(rows.map((r) => [r.feature, { replies: r._count._all, costUsd: r._sum.costUsd ?? 0 }]));
    return { since: start.toISOString(), replies, costUsd, byFeature };
  }

  // ─── A IA não soube responder ──────────────────────────────────────────────

  /** Perguntas abertas dos últimos 30 dias, da mais nova para a mais antiga. */
  listGaps(tenantId: string) {
    const since = new Date(Date.now() - GAP_DAYS * 86_400_000);
    return this.prisma.aiGap.findMany({
      where: { tenantId, status: 'OPEN', createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, question: true, contactName: true, conversationId: true, createdAt: true },
    });
  }

  async dismissGap(tenantId: string, id: string) {
    const { count } = await this.prisma.aiGap.updateMany({
      where: { id, tenantId, status: 'OPEN' },
      data: { status: 'DISMISSED', resolvedAt: new Date() },
    });
    if (!count) throw new NotFoundException('Pergunta não encontrada.');
    return { ok: true };
  }

  /** Ensinar: vira uma Pergunta e resposta na base e sai da lista. */
  async teachGap(tenantId: string, id: string, body: { question?: string; answer?: string }) {
    const gap = await this.prisma.aiGap.findFirst({ where: { id, tenantId, status: 'OPEN' } });
    if (!gap) throw new NotFoundException('Pergunta não encontrada.');
    const item = await this.addKnowledge(tenantId, { kind: 'QA', title: body.question?.trim() || gap.question, content: body.answer });
    await this.prisma.aiGap.update({ where: { id }, data: { status: 'TAUGHT', knowledgeId: item.id, resolvedAt: new Date() } });
    return item;
  }
}
