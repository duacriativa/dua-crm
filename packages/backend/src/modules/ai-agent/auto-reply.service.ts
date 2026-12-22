import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../prisma/prisma.service';
import { WhatsAppCloudService } from '../whatsapp-cloud/whatsapp-cloud.service';
import { InstagramService } from '../instagram/instagram.service';
import { NotifyService } from '../notifications/notify.service';
import {
  AI_FOLLOWUP_SENDER, AI_SENDER, buildAgentSystem, contactFacts, dropRepeats, buildTranscript, followUpDue, followUpHourOk, isAiSender, isMeetingReminderWindow,
  loadAgentConfig, loadKnowledgeText, parseAgentReply, typingDelayMs,
} from './agent-context';
import { callAgent, recordUsage } from './agent-llm';
import { recordGap } from './gaps';
import { SchedulingService } from '../scheduling/scheduling.service';
import { AiSlot, bookingPrompt, extractBooking, pickAiSlots, slotLabel } from './agent-booking';
import { greetingFirstName, looksLikeCompanyName } from '../../common/person-name.util';
import { extractPersonName, NAME_NOTE_PREFIX } from '../automations/automation-steps';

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

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloud: WhatsAppCloudService,
    private readonly instagram: InstagramService,
    private readonly notify: NotifyService,
    private readonly scheduling: SchedulingService,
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
        // Call futura marcada trava o follow-up de qualificação (só lembrete de véspera/dia)
        const meeting = await this.upcomingMeeting(row.tenantId, row.conversationId);
        const due = followUpDue({
          now, cfg, nudges,
          lastIsAi: last.direction === 'OUTBOUND' && isAiSender(last.senderName),
          lastAt: last.sentAt.getTime(),
          lastInboundAt: lastIn ? lastIn.sentAt.getTime() : null,
          meetingStartAt: meeting ? meeting.startAt.getTime() : null,
          meetingStatus: meeting?.status ?? null,
        });
        if (!due) continue;
        this.busy.add(row.conversationId);
        try {
          await this.sendFollowUp(row.conversationId, due, meeting);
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

  /** Próxima reunião marcada do contato da conversa (null = sem call futura). */
  private async upcomingMeeting(tenantId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, tenantId }, select: { contactId: true },
    });
    if (!conv) return null;
    return this.prisma.meeting.findFirst({
      where: { tenantId, contactId: conv.contactId, status: 'SCHEDULED', startAt: { gt: new Date() } },
      orderBy: { startAt: 'asc' },
      select: { id: true, startAt: true, status: true, bookingPage: { select: { timezone: true } } },
    });
  }

  private async sendFollowUp(
    conversationId: string,
    which: 1 | 2,
    meeting?: { id: string; startAt: Date; status: string; bookingPage: { timezone: string } | null } | null,
  ) {
    const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId }, include: { contact: true } });
    if (!conv || conv.status === 'RESOLVED' || conv.status === 'ARCHIVED') return;
    // Remarcou para mais longe ou cancelou enquanto esperava: o lembrete de reunião não sai.
    // (Se cancelou, o follow-up normal volta no próximo ciclo, pela regra sem reunião.)
    if (meeting) {
      const current = await this.upcomingMeeting(conv.tenantId, conversationId);
      if (!current || current.id !== meeting.id || !isMeetingReminderWindow(Date.now(), current.startAt.getTime())) return;
      meeting = current;
    }
    const recent = (await this.prisma.message.findMany({
      where: { conversationId }, orderBy: { sentAt: 'desc' }, take: 30,
      select: { direction: true, type: true, content: true, transcription: true, senderName: true },
    })).reverse();
    const [config, knowledge] = await Promise.all([loadAgentConfig(this.prisma, conv.tenantId), loadKnowledgeText(this.prisma, conv.tenantId)]);
    const ask = meeting
      ? `O cliente já tem reunião marcada com o Daniel para ${slotLabel(meeting.startAt.toISOString(), meeting.bookingPage?.timezone ?? 'America/Sao_Paulo')}. Escreva UMA mensagem curta (um balão só) só lembrando da reunião, confirmando o dia e a hora. Nada de pergunta de qualificação, nada de cobrar resposta anterior, nada de tarefa para ele pensar antes. Se precisar mudar o horário, ele pode remarcar pelo link que chegou na confirmação.`
      : which === 1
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
    if (meeting) {
      const current = await this.upcomingMeeting(conv.tenantId, conversationId);
      if (!current || current.id !== meeting.id || current.startAt.getTime() !== meeting.startAt.getTime()) return;
    }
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

  /** Um bot chegou na etapa "Ligar a IA": ela assume a conversa (e responde já, se o cliente estiver esperando). */
  @OnEvent('ai.takeover', { async: true })
  async onTakeover(e: InboundEvent) {
    try {
      await this.setActive(e.tenantId, e.conversationId, true);
      this.logger.log(`Conversa ${e.conversationId}: bot passou a conversa, IA assumiu`);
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
    // Nome informado na conversa vira nome da pessoa no cadastro, empresa vai para o campo dela.
    // Sem isso a Aline dizia o nome para a IA e o template seguinte saía "Oi, Glamfitx!".
    const personName = await this.savePersonNameFromChat(conv, recent).catch((err) => {
      this.logger.warn(`Conversa ${conversationId}: não gravou o nome da pessoa (${err.message})`);
      return null;
    });
    const transcript = buildTranscript(recent, config.name);
    const greeting = personName ?? greetingFirstName(conv.contact.name, conv.contact.companyName);
    const company = conv.contact.companyName
      ?? (looksLikeCompanyName(conv.contact.name) ? conv.contact.name : null);
    const profile = greeting
      ? `\nNome da pessoa: ${greeting}${company ? `, da empresa ${company}` : ''} (use o primeiro nome dela com naturalidade; nunca chame a pessoa pelo nome da empresa).`
      : `\nNome da pessoa ainda não confirmado${company ? `; o cadastro só tem o nome da empresa, ${company}` : ''}. Não cumprimente pelo nome da empresa: saudação neutra e, no primeiro contato, pergunte de leve como pode chamar a pessoa.`;
    const facts = contactFacts(conv.contact);
    // "digitando…" enquanto a IA pensa a resposta
    if (conv.channel !== 'INSTAGRAM') await this.cloud.markRead(conv.tenantId, conversationId, true);
    const previousAi = recent.filter((m) => m.direction === 'OUTBOUND' && isAiSender(m.senderName)).map((m) => m.content || '');
    // Horários livres do Daniel: a IA oferece na conversa em vez de mandar o link da agenda
    let slots: AiSlot[] = [];
    let agenda = '';
    const loadAgenda = async () => {
      try {
        const a = await this.scheduling.agendaForAi(conv.tenantId, conv.contactId);
        slots = a && !a.scheduled ? pickAiSlots(a.days, a.timezone) : [];
        agenda = a ? bookingPrompt({ slots, bookingUrl: a.bookingUrl, scheduledLabel: a.scheduled }) : '';
      } catch (err: any) {
        this.logger.warn(`Conversa ${conversationId}: agenda indisponível para a IA (${err.message})`);
        slots = []; agenda = '';
      }
    };
    await loadAgenda();
    const ask = async (extra = '') => {
      const { text, usage } = await callAgent({
        model: config.model,
        system: buildAgentSystem(config, knowledge, { chat: true }),
        prompt: `Conversa até agora:${profile}${facts}\n${transcript}${agenda}\n\nEscreva a próxima resposta de ${config.name}.${extra} Responda só com o texto dos balões.`,
      });
      await recordUsage(this.prisma, conv.tenantId, 'reply', usage);
      const booking = extractBooking(text);
      const parsed = parseAgentReply(booking.text);
      return { ...parsed, bubbles: dropRepeats(parsed.bubbles, previousAi), booking };
    };
    let { bubbles, handoff, unknown, booking } = await ask();
    // Saiu só repetição do que ela já mandou: tenta mais uma vez, avisando
    if (!bubbles.length && !handoff) {
      ({ bubbles, handoff, unknown, booking } = await ask(' Atenção: não repita nada que você já mandou e não cumprimente de novo; responda ao que o cliente acabou de dizer e siga o roteiro.'));
    }
    // O cliente escolheu um horário: marca antes de confirmar, para a confirmação ser verdade
    if (booking.slotId) {
      const slot = slots.find((x) => x.id === booking.slotId);
      let booked = false;
      if (slot) {
        try {
          await this.scheduling.bookForAi(conv.tenantId, conv.contactId, slot.startAt, booking.email);
          booked = true;
          this.logger.log(`Conversa ${conversationId}: IA marcou reunião para ${slot.label}`);
        } catch (err: any) {
          this.logger.warn(`Conversa ${conversationId}: não deu para marcar ${slot.label} (${err.message})`);
        }
      }
      if (!booked) {
        await loadAgenda();
        ({ bubbles, handoff, unknown } = await ask(' Atenção: o horário que o cliente escolheu não está mais livre. Avise de leve, sem marcar nada, e ofereça outros 2 horários da agenda.'));
      }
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

  /**
   * Grava o nome da pessoa dito na conversa quando o cadastro só tem a empresa.
   * Só lê a resposta logo depois de a IA perguntar o nome, ou frase de apresentação
   * ("me chamo Aline", "sou a Aline"). Empresa antiga vai para companyName.
   */
  private async savePersonNameFromChat(
    conv: { id: string; tenantId: string; contactId: string; contact: { name: string; companyName?: string | null } },
    recent: { direction: string; content: string | null; transcription?: string | null }[],
  ): Promise<string | null> {
    if (greetingFirstName(conv.contact.name, conv.contact.companyName)) return null;
    let found: string | null = null;
    for (let i = 0; i < recent.length; i++) {
      const msg = recent[i];
      if (msg.direction !== 'INBOUND') continue;
      const text = (msg.content || msg.transcription || '').trim();
      if (!text) continue;
      const prevOut = [...recent.slice(0, i)].reverse().find((m) => m.direction === 'OUTBOUND');
      const askedName = /como (posso|posso te|te) chamar|como (você|vc) se chama|qual (é )?o seu nome|seu nome/i
        .test(prevOut?.content || '');
      const intro = /\b(me chamo|meu nome (é|eh)|pode me chamar de|me chama de|sou (o |a )|aqui (é|eh) (o |a ))/i.test(text);
      if (!askedName && !intro) continue;
      found = extractPersonName(text) ?? found;
    }
    if (!found) return null;
    const before = (conv.contact.name || '').trim();
    await this.prisma.contact.update({
      where: { id: conv.contactId },
      data: {
        name: found,
        ...(!conv.contact.companyName && looksLikeCompanyName(before) ? { companyName: before } : {}),
      },
    });
    await this.prisma.activity.create({
      data: {
        tenantId: conv.tenantId, contactId: conv.contactId, conversationId: conv.id,
        type: 'NOTE', authorName: 'Bot',
        content: `${NAME_NOTE_PREFIX} ${found}${before && before !== found ? ` (antes: ${before.slice(0, 120)})` : ''}`,
      },
    }).catch(() => undefined);
    conv.contact.name = found;
    return found.split(/\s+/)[0];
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

  private async findConversation(tenantId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, tenantId },
      select: { id: true, contactId: true, externalId: true },
    });
    if (!conv) throw new NotFoundException('Conversa não encontrada.');
    return conv;
  }
}
