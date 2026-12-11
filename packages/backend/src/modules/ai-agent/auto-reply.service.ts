import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../prisma/prisma.service';
import { WhatsAppCloudService } from '../whatsapp-cloud/whatsapp-cloud.service';
import { InstagramService } from '../instagram/instagram.service';
import { NotifyService } from '../notifications/notify.service';
import {
  AI_FOLLOWUP_SENDER, AI_SENDER, buildAgentSystem, canAutoStart, contactFacts, dropRepeats, buildTranscript, followUpDue, followUpHourOk, isAiSender,
  loadAgentConfig, loadKnowledgeText, parseAgentReply, typingDelayMs,
} from './agent-context';
import { callAgent, recordUsage } from './agent-llm';
import { recordGap } from './gaps';

/** Espera o cliente terminar de mandar (várias mensagens seguidas viram uma resposta só). */
const DEBOUNCE_MS = 8_000;
/** Respostas da IA por conversa antes de parar e chamar a equipe (proteção contra loop). */
const MAX_REPLIES = 25;
const BOT_ACTIVE = ['RUNNING', 'WAITING_REPLY'];
/** De quanto em quanto tempo procura conversas em que o cliente sumiu. */
const FOLLOW_UP_TICK_MS = 2 * 60_000;

type StopReason = 'human' | 'handoff' | 'manual' | 'limit' | 'error';

interface InboundEvent { tenantId: string; conversationId: string }

/**
 * "Responde sozinha": nas conversas em que a IA foi ligada, ela responde o cliente.
 * Para quando alguém da equipe escreve, quando ela chama a equipe ou quando é desligada.
 */
@Injectable()
export class AiAutoReplyService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('IA');
  private followUpTimer?: NodeJS.Timeout;
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly busy = new Set<string>();
  private readonly again = new Set<string>();
  /** Conversas novas esperando a IA decidir se entra sozinha (canal no "Responde sozinha"). */
  private readonly pendingStart = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloud: WhatsAppCloudService,
    private readonly instagram: InstagramService,
    private readonly notify: NotifyService,
  ) {}

  onModuleInit() {
    this.followUpTimer = setInterval(() => void this.checkFollowUps(), FOLLOW_UP_TICK_MS);
  }

  onModuleDestroy() {
    for (const t of this.timers.values()) clearTimeout(t);
    if (this.followUpTimer) clearInterval(this.followUpTimer);
  }

  // ─── Lembrete quando o cliente some ────────────────────────────────────────

  private async checkFollowUps() {
    const now = Date.now();
    if (!followUpHourOk(now)) return;
    try {
      const rows = await this.prisma.aiConversation.findMany({ where: { active: true }, select: { conversationId: true, tenantId: true } });
      const cfgs = new Map<string, Awaited<ReturnType<typeof loadAgentConfig>>>();
      for (const row of rows) {
        if (this.busy.has(row.conversationId) || this.timers.has(row.conversationId)) continue;
        if (!cfgs.has(row.tenantId)) cfgs.set(row.tenantId, await loadAgentConfig(this.prisma, row.tenantId));
        const cfg = cfgs.get(row.tenantId)!.followUp;
        if (!cfg.enabled) continue;
        const [last, lastIn] = await Promise.all([
          this.prisma.message.findFirst({ where: { conversationId: row.conversationId }, orderBy: { sentAt: 'desc' }, select: { direction: true, senderName: true, sentAt: true } }),
          this.prisma.message.findFirst({ where: { conversationId: row.conversationId, direction: 'INBOUND' }, orderBy: { sentAt: 'desc' }, select: { sentAt: true } }),
        ]);
        if (!last) continue;
        const nudges = lastIn
          ? await this.prisma.message.count({ where: { conversationId: row.conversationId, senderName: AI_FOLLOWUP_SENDER, sentAt: { gt: lastIn.sentAt } } })
          : 0;
        const due = followUpDue({
          now, cfg, nudges,
          lastIsAi: last.direction === 'OUTBOUND' && isAiSender(last.senderName),
          lastAt: last.sentAt.getTime(),
          lastInboundAt: lastIn ? lastIn.sentAt.getTime() : null,
        });
        if (!due) continue;
        this.busy.add(row.conversationId);
        try {
          await this.sendFollowUp(row.conversationId, due);
        } catch (err: any) {
          this.logger.error(`Lembrete na conversa ${row.conversationId}: ${err.message}`);
        } finally {
          this.busy.delete(row.conversationId);
          if (this.again.delete(row.conversationId)) this.schedule(row.conversationId, 1_000);
        }
      }
    } catch (err: any) {
      this.logger.error(`Falha ao procurar lembretes: ${err.message}`);
    }
  }

  private async sendFollowUp(conversationId: string, which: 1 | 2) {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId }, include: { contact: true } });
    if (!conv || conv.status === 'RESOLVED' || conv.status === 'ARCHIVED') return;
    const recent = (await this.prisma.message.findMany({
      where: { conversationId }, orderBy: { sentAt: 'desc' }, take: 30,
      select: { direction: true, type: true, content: true, transcription: true, senderName: true },
    })).reverse();
    const [config, knowledge] = await Promise.all([loadAgentConfig(this.prisma, conv.tenantId), loadKnowledgeText(this.prisma, conv.tenantId)]);
    const ask = which === 1
      ? 'O cliente parou de responder faz um tempinho. Escreva UMA mensagem curta (um balão só) puxando a conversa de volta, de leve e sem cobrar: pergunte se ainda tá por aí ou retome a última pergunta de outro jeito, mais fácil de responder. Não repita a mesma frase.'
      : 'O cliente não respondeu nem o lembrete anterior. Escreva UMA última mensagem curta (um balão só), bem leve, deixando a porta aberta (ex.: se agora não for o momento, é só chamar aqui quando quiser). Não insista, não repita perguntas.';
    const { text, usage } = await callAgent({
      model: config.model,
      system: buildAgentSystem(config, knowledge, { chat: true }),
      prompt: `Conversa até agora:
${buildTranscript(recent, config.name)}

${ask} Responda só com o texto do balão.`,
    });
    await recordUsage(this.prisma, conv.tenantId, 'reply', usage);
    const bubble = parseAgentReply(text).bubbles[0];
    if (!bubble) return;
    // Pode ter mudado enquanto a IA escrevia
    const [still, last] = await Promise.all([
      this.prisma.aiConversation.findUnique({ where: { conversationId }, select: { active: true } }),
      this.prisma.message.findFirst({ where: { conversationId }, orderBy: { sentAt: 'desc' }, select: { direction: true } }),
    ]);
    if (!still?.active || last?.direction !== 'OUTBOUND') return;
    if (conv.channel !== 'INSTAGRAM') await this.cloud.markRead(conv.tenantId, conversationId, true);
    await new Promise((r) => setTimeout(r, typingDelayMs(bubble)));
    await this.send(conv, bubble, AI_FOLLOWUP_SENDER);
    this.logger.log(`Conversa ${conversationId}: lembrete ${which} enviado`);
  }

  // ─── Ligar e desligar por conversa ─────────────────────────────────────────

  async state(tenantId: string, conversationId: string) {
    await this.findConversation(tenantId, conversationId);
    const row = await this.prisma.aiConversation.findUnique({ where: { conversationId } });
    return {
      active: !!row?.active,
      replies: row?.replies ?? 0,
      stopReason: row?.stopReason ?? null,
      stoppedAt: row?.stoppedAt ?? null,
    };
  }

  async setActive(tenantId: string, conversationId: string, active: boolean) {
    const conv = await this.findConversation(tenantId, conversationId);
    if (active) {
      if ((conv.externalId || '').endsWith('@g.us')) throw new BadRequestException('A IA não atende grupos.');
      const now = new Date();
      await this.prisma.aiConversation.upsert({
        where: { conversationId },
        create: { conversationId, tenantId, active: true, startedAt: now },
        update: { active: true, replies: 0, startedAt: now, stoppedAt: null, stopReason: null },
      });
      // Bots de automação desse contato param, para não falarem os dois ao mesmo tempo
      await this.prisma.automationRun.updateMany({
        where: { tenantId, contactId: conv.contactId, status: { in: BOT_ACTIVE as any }, meetingId: null },
        data: { status: 'HANDED_OFF', finishedAt: now, nextRunAt: null },
      }).catch(() => undefined);
      // Cliente esperando resposta: a IA já responde
      const last = await this.prisma.message.findFirst({
        where: { conversationId }, orderBy: { sentAt: 'desc' }, select: { direction: true },
      });
      if (last?.direction === 'INBOUND') this.schedule(conversationId, 1_500);
    } else {
      await this.stop(conversationId, 'manual');
    }
    return this.state(tenantId, conversationId);
  }

  // ─── Eventos ───────────────────────────────────────────────────────────────

  @OnEvent('whatsapp.inbound', { async: true })
  async onWhatsApp(e: InboundEvent) {
    await this.onInbound(e);
  }

  @OnEvent('instagram.inbound', { async: true })
  async onInstagram(e: InboundEvent) {
    await this.onInbound(e);
  }

  /** Um bot passou a conversa para a IA (lead do formulário respondeu o template). */
  @OnEvent('ai.takeover', { async: true })
  async onTakeover(e: InboundEvent) {
    try {
      const exists = await this.prisma.aiConversation.findUnique({ where: { conversationId: e.conversationId }, select: { conversationId: true } });
      if (exists) return; // a IA já esteve aqui: se saiu, foi por um motivo
      await this.prisma.aiConversation.create({
        data: { conversationId: e.conversationId, tenantId: e.tenantId, active: true, startedAt: new Date() },
      });
      this.logger.log(`Conversa ${e.conversationId}: lead do formulário respondeu, IA assumiu do bot`);
      this.schedule(e.conversationId, DEBOUNCE_MS);
    } catch (err: any) {
      this.logger.error(`Falha ao passar a conversa ${e.conversationId} para a IA: ${err.message}`);
    }
  }

  /** Alguém da equipe escreveu (pelo CRM ou pelo app): a IA sai da conversa. */
  @OnEvent('conversation.human_message', { async: true })
  async onHuman(e: InboundEvent) {
    try {
      const row = await this.prisma.aiConversation.findUnique({ where: { conversationId: e.conversationId } });
      if (row?.active) {
        await this.stop(e.conversationId, 'human');
        this.logger.log(`Conversa ${e.conversationId}: equipe assumiu, IA parou`);
      }
    } catch (err: any) {
      this.logger.error(`Falha ao pausar a IA na conversa ${e.conversationId}: ${err.message}`);
    }
  }

  private async onInbound(e: InboundEvent) {
    try {
      const row = await this.prisma.aiConversation.findUnique({ where: { conversationId: e.conversationId } });
      if (row) {
        if (row.active && row.tenantId === e.tenantId) this.schedule(e.conversationId, DEBOUNCE_MS);
        return;
      }
      // Canal no "Responde sozinha": espera o cliente terminar de escrever e vê se a IA pode entrar
      if (await this.channelIsAuto(e.tenantId, e.conversationId)) {
        this.pendingStart.add(e.conversationId);
        this.schedule(e.conversationId, DEBOUNCE_MS);
      }
    } catch (err: any) {
      this.logger.error(`Falha ao receber mensagem para a IA (${e.conversationId}): ${err.message}`);
    }
  }

  // ─── Resposta ──────────────────────────────────────────────────────────────

  private schedule(conversationId: string, ms: number) {
    const old = this.timers.get(conversationId);
    if (old) clearTimeout(old);
    this.timers.set(conversationId, setTimeout(() => {
      this.timers.delete(conversationId);
      void this.run(conversationId);
    }, ms));
  }

  private async run(conversationId: string) {
    if (this.busy.has(conversationId)) {
      this.again.add(conversationId);
      return;
    }
    this.busy.add(conversationId);
    try {
      await this.reply(conversationId);
    } catch (err: any) {
      this.logger.error(`Conversa ${conversationId}: ${err.message}`);
      await this.stop(conversationId, 'error', err.message).catch(() => undefined);
    } finally {
      this.busy.delete(conversationId);
      if (this.again.delete(conversationId)) this.schedule(conversationId, 1_000);
    }
  }

  private async reply(conversationId: string) {
    let row = await this.prisma.aiConversation.findUnique({ where: { conversationId } });
    if (!row && this.pendingStart.delete(conversationId)) row = await this.autoStart(conversationId);
    if (!row?.active) return;
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId }, include: { contact: true } });
    if (!conv) return;

    const recent = (await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { sentAt: 'desc' },
      take: 30,
      select: { direction: true, type: true, content: true, transcription: true, senderName: true },
    })).reverse();
    if (recent[recent.length - 1]?.direction !== 'INBOUND') return; // já respondida

    if (row.replies >= MAX_REPLIES) {
      await this.stop(conversationId, 'limit');
      return;
    }

    const [config, knowledge] = await Promise.all([
      loadAgentConfig(this.prisma, conv.tenantId),
      loadKnowledgeText(this.prisma, conv.tenantId),
    ]);
    const transcript = buildTranscript(recent, config.name);
    const profile = conv.contact.name ? `\nNome no perfil do cliente: ${conv.contact.name} (use o primeiro nome com naturalidade; se parecer nome de loja ou apelido estranho, não use).` : '';
    const facts = contactFacts(conv.contact);
    // "digitando…" enquanto a IA pensa a resposta
    if (conv.channel !== 'INSTAGRAM') await this.cloud.markRead(conv.tenantId, conversationId, true);
    const previousAi = recent.filter((m) => m.direction === 'OUTBOUND' && isAiSender(m.senderName)).map((m) => m.content || '');
    const ask = async (extra = '') => {
      const { text, usage } = await callAgent({
        model: config.model,
        system: buildAgentSystem(config, knowledge, { chat: true }),
        prompt: `Conversa até agora:${profile}${facts}\n${transcript}\n\nEscreva a próxima resposta de ${config.name}.${extra} Responda só com o texto dos balões.`,
      });
      await recordUsage(this.prisma, conv.tenantId, 'reply', usage);
      const parsed = parseAgentReply(text);
      return { ...parsed, bubbles: dropRepeats(parsed.bubbles, previousAi) };
    };
    let { bubbles, handoff, unknown } = await ask();
    // Saiu só repetição do que ela já mandou: tenta mais uma vez, avisando
    if (!bubbles.length && !handoff) {
      ({ bubbles, handoff, unknown } = await ask(' Atenção: não repita nada que você já mandou e não cumprimente de novo; responda ao que o cliente acabou de dizer e siga o roteiro.'));
    }
    if (!bubbles.length && !handoff) {
      this.logger.warn(`Conversa ${conversationId}: a IA só repetiu mensagens; nada enviado`);
      return;
    }

    for (const bubble of bubbles) {
      // "digitando…" para o cliente enquanto a IA "escreve" (também marca a mensagem dele como lida)
      if (conv.channel !== 'INSTAGRAM') await this.cloud.markRead(conv.tenantId, conversationId, true);
      await new Promise((r) => setTimeout(r, typingDelayMs(bubble)));
      // A equipe pode ter assumido enquanto a IA "digitava"
      const still = await this.prisma.aiConversation.findUnique({ where: { conversationId }, select: { active: true } });
      if (!still?.active) return;
      await this.send(conv, bubble);
    }
    await this.prisma.aiConversation.update({
      where: { conversationId },
      data: { replies: { increment: 1 }, lastReplyAt: new Date() },
    });
    if (unknown) {
      const lastClient = [...recent].reverse().find((m) => m.direction === 'INBOUND');
      await recordGap(this.prisma, conv.tenantId, transcript, {
        conversationId, contactName: conv.contact.name, lastClientMessage: lastClient?.content || lastClient?.transcription || '',
      });
    }
    if (handoff) {
      await this.stop(conversationId, 'handoff', unknown ? 'unknown' : undefined, transcript + bubbles.map((b) => `\n${config.name}: ${b}`).join(''));
    }
  }

  private async send(
    conv: { id: string; tenantId: string; channel: string; externalId: string | null; contact: { phone: string | null; instagramId: string | null } },
    text: string,
    senderName: string = AI_SENDER,
  ) {
    let externalId: string | null;
    if (conv.channel === 'INSTAGRAM') {
      ({ externalId } = await this.instagram.sendFromInbox(conv.tenantId, conv, text));
    } else {
      const ext = conv.externalId || '';
      const to = (conv.contact.phone || '').replace(/\D/g, '') || (ext.endsWith('@s.whatsapp.net') ? ext.replace(/\D/g, '') : '');
      if (!to) throw new Error('Conversa sem número para responder.');
      ({ externalId } = await this.cloud.sendText(conv.tenantId, to, text));
    }
    await this.prisma.message.create({
      data: { conversationId: conv.id, direction: 'OUTBOUND', type: 'TEXT', content: text, sentAt: new Date(), externalId, senderName },
    });
    await this.prisma.conversation.update({ where: { id: conv.id }, data: { updatedAt: new Date() } });
  }

  /** Tira a IA da conversa e, quando não foi a equipe que assumiu, deixa uma nota explicando. */
  private async stop(conversationId: string, reason: StopReason, detail?: string, transcript?: string) {
    const { count } = await this.prisma.aiConversation.updateMany({
      where: { conversationId, active: true },
      data: { active: false, stoppedAt: new Date(), stopReason: reason },
    });
    if (!count || reason === 'human' || reason === 'manual') return;

    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { tenantId: true, contactId: true, contact: { select: { name: true, phone: true } } },
    });
    if (!conv) return;

    let note: string;
    if (reason === 'handoff') {
      const summary = transcript ? await this.summarize(conv.tenantId, transcript) : '';
      const why = detail === 'unknown'
        ? ' Ela não soube responder: a pergunta foi para "A IA não soube responder" no Agente de IA, onde dá para ensinar a resposta.'
        : '';
      note = `🤖 A IA chamou a equipe e saiu da conversa.${why}${summary ? `\n\n${summary}` : ''}`;
    } else if (reason === 'limit') {
      note = `🤖 A IA respondeu ${MAX_REPLIES} vezes nesta conversa e parou. Alguém da equipe assume daqui.`;
    } else {
      note = `🤖 A IA parou por um erro e não respondeu a última mensagem.${detail ? `\nDetalhe: ${detail.slice(0, 300)}` : ''}`;
    }
    await this.prisma.activity.create({
      data: { tenantId: conv.tenantId, contactId: conv.contactId, conversationId, type: 'NOTE', content: note, authorName: 'IA' },
    });
    const who = conv.contact.name || conv.contact.phone || 'Contato';
    this.notify.send(conv.tenantId, 'team_note', {
      title: reason === 'handoff' ? `IA chamou a equipe — ${who}` : `IA parou — ${who}`,
      body: note.replace('🤖 ', '').slice(0, 200),
      url: conv.contact.phone ? `/dashboard/conversas?phone=${encodeURIComponent(conv.contact.phone)}` : '/dashboard/conversas',
      tag: `ai-${conversationId}`,
    });
  }

  /** Resumo do lead para quem vai assumir (sempre no Haiku, é barato). */
  private async summarize(tenantId: string, transcript: string): Promise<string> {
    try {
      const { text, usage } = await callAgent({
        model: 'claude-haiku-5-5',
        system: 'Você resume conversas de atendimento para a equipe comercial da Dua Criativa. Escreva em português, curto, sem markdown.',
        prompt: `Conversa:\n${transcript}\n\nEscreva até 5 linhas: nome e marca, segmento e onde vende, investimento em anúncios, maior desafio e por que a IA chamou a equipe. Pule o que não apareceu na conversa.`,
        timeoutMs: 20_000,
      });
      await recordUsage(this.prisma, tenantId, 'reply', usage);
      return text.slice(0, 1200);
    } catch {
      return '';
    }
  }

  // ─── Entrar sozinha (canal no "Responde sozinha") ──────────────────────────

  private async channelIsAuto(tenantId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({ where: { id: conversationId, tenantId }, select: { channel: true } });
    if (!conv) return false;
    const { channels } = await loadAgentConfig(this.prisma, tenantId);
    return (conv.channel === 'INSTAGRAM' ? channels.instagram : channels.whatsapp) === 'auto';
  }

  /** Liga a IA numa conversa nova se o canal estiver no "Responde sozinha" e o contato for lead novo. */
  private async autoStart(conversationId: string) {
    const conv = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        tenantId: true, contactId: true, externalId: true, channel: true,
        contact: { select: { type: true, createdAt: true, monthlyRevenue: true, saleModel: true, tags: true } },
      },
    });
    if (!conv || !(await this.channelIsAuto(conv.tenantId, conversationId))) return null;
    const [outbound, bot] = await Promise.all([
      this.prisma.message.findFirst({ where: { conversationId, direction: 'OUTBOUND' }, select: { id: true } }),
      this.prisma.automationRun.findFirst({ where: { tenantId: conv.tenantId, contactId: conv.contactId, status: { in: BOT_ACTIVE as any } }, select: { id: true } }),
    ]);
    const ok = canAutoStart({
      now: Date.now(),
      isGroup: (conv.externalId || '').endsWith('@g.us'),
      contact: conv.contact as any,
      hasOutbound: !!outbound,
      hadAi: false,
      botRunning: !!bot,
    });
    if (!ok) return null;
    try {
      const row = await this.prisma.aiConversation.create({
        data: { conversationId, tenantId: conv.tenantId, active: true, startedAt: new Date() },
      });
      this.logger.log(`Conversa ${conversationId}: contato novo, IA entrou sozinha (${conv.channel})`);
      return row;
    } catch {
      return null; // já existe (ligada à mão nesse meio-tempo)
    }
  }

  private async findConversation(tenantId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, tenantId },
      select: { id: true, contactId: true, externalId: true },
    });
    if (!conv) throw new NotFoundException('Conversa não encontrada.');
    return conv;
  }
}
