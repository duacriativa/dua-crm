import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../prisma/prisma.service';
import { WhatsAppCloudService } from '../whatsapp-cloud/whatsapp-cloud.service';
import { InstagramService } from '../instagram/instagram.service';
import { NotifyService } from '../notifications/notify.service';
import {
  AI_SENDER, buildAgentSystem, buildTranscript, loadAgentConfig, loadKnowledgeText, parseAgentReply, typingDelayMs,
} from './agent-context';
import { callAgent, recordUsage } from './agent-llm';
import { recordGap } from './gaps';

/** Espera o cliente terminar de mandar (várias mensagens seguidas viram uma resposta só). */
const DEBOUNCE_MS = 8_000;
/** Respostas da IA por conversa antes de parar e chamar a equipe (proteção contra loop). */
const MAX_REPLIES = 25;
const BOT_ACTIVE = ['RUNNING', 'WAITING_REPLY'];

type StopReason = 'human' | 'handoff' | 'manual' | 'limit' | 'error';

interface InboundEvent { tenantId: string; conversationId: string }

/**
 * "Responde sozinha": nas conversas em que a IA foi ligada, ela responde o cliente.
 * Para quando alguém da equipe escreve, quando ela chama a equipe ou quando é desligada.
 */
@Injectable()
export class AiAutoReplyService implements OnModuleDestroy {
  private readonly logger = new Logger('IA');
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly busy = new Set<string>();
  private readonly again = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloud: WhatsAppCloudService,
    private readonly instagram: InstagramService,
    private readonly notify: NotifyService,
  ) {}

  onModuleDestroy() {
    for (const t of this.timers.values()) clearTimeout(t);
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
      if (row?.active && row.tenantId === e.tenantId) this.schedule(e.conversationId, DEBOUNCE_MS);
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
    const row = await this.prisma.aiConversation.findUnique({ where: { conversationId } });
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
    // "digitando…" enquanto a IA pensa a resposta
    if (conv.channel !== 'INSTAGRAM') await this.cloud.markRead(conv.tenantId, conversationId, true);
    const { text, usage } = await callAgent({
      model: config.model,
      system: buildAgentSystem(config, knowledge, { chat: true }),
      prompt: `Conversa até agora:${profile}\n${transcript}\n\nEscreva a próxima resposta de ${config.name}. Responda só com o texto dos balões.`,
    });
    await recordUsage(this.prisma, conv.tenantId, 'reply', usage);
    const { bubbles, handoff, unknown } = parseAgentReply(text);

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
      data: { conversationId: conv.id, direction: 'OUTBOUND', type: 'TEXT', content: text, sentAt: new Date(), externalId, senderName: AI_SENDER },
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

  private async findConversation(tenantId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, tenantId },
      select: { id: true, contactId: true, externalId: true },
    });
    if (!conv) throw new NotFoundException('Conversa não encontrada.');
    return conv;
  }
}
