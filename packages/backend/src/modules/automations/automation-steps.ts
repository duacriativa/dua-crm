// Passos de um bot (coluna Automation.actions), executados em ordem pelo AutomationRunner.
// Cada passo tem um `id` estável; desvios ("ir para") apontam para esse id.
// Textos aceitam {{nome}}, {{primeiro_nome}}, {{canal_venda}}, {{modelo_venda}}, {{faturamento}}, {{origem}} e {{respostas}}.
// Nos bots de reunião também {{reuniao_data}}, {{reuniao_hora}}, {{meet}}, {{link_remarcar}} e {{link_agendamento}}. {{telefone}} serve para os avisos do time.
import { greetingFirstName, splitPersonCompany } from '../../common/person-name.util';

/** Destino de um desvio: vazio = próximo passo, "end" = encerra o bot, senão o id de um passo. */
export type StepTarget = string | undefined;

/** Espera que termina no próximo dia útil (seg–sex) nesse horário de Brasília, ex.: "10:00"; com alignWeekends, em qualquer dia. */
type Align = { alignTo?: string; alignWeekends?: boolean };

/** Posição do cartão no editor visual (não afeta a execução). */
export type StepPos = { x: number; y: number };

export type AutomationStep = { id?: string; name?: string; pos?: StepPos } & (
  | ({ type: 'wait'; seconds: number } & Align)
  // `buttons`: botões de resposta rápida do template enviado antes; cada um pode desviar para um passo.
  // Qualquer outra resposta segue por onReply. Sem onTimeout → encerra.
  // classifyOrigin: a pergunta foi "como conheceu a Dua?" — lê a resposta escrita e grava a origem do contato.
  // captureName: a pergunta foi "como posso te chamar?" — lê o nome da resposta e grava no contato.
  | ({ type: 'wait_reply'; captureInstagram?: boolean; captureName?: boolean; classifyOrigin?: boolean; timeoutSeconds?: number; buttons?: { title: string; goto?: StepTarget }[]; onReply?: StepTarget; onTimeout?: StepTarget } & Align)
  | { type: 'send_text'; text: string }
  | {
      type: 'send_template';
      templateName: string;
      language: string;
      parameterFormat?: 'POSITIONAL' | 'NAMED';
      bodyText?: string; // corpo do template, só para gravar o balão com o texto preenchido
      params?: { key: string; value: string }[]; // variáveis do corpo, na ordem
    }
  | ({
      // Mensagem com botões (até 3) e espera a escolha; cada botão pode desviar para um passo
      type: 'send_buttons';
      text: string;
      buttons: { title: string; goto?: StepTarget }[];
      onOther?: StepTarget; // respondeu escrevendo em vez de tocar num botão
      timeoutSeconds?: number;
      onTimeout?: StepTarget;
    } & Align)
  | { type: 'move_stage'; stageId?: string; stageName?: string }
  | { type: 'add_tag'; tag: string }
  | { type: 'notify'; text: string; to?: string } // nota interna na conversa + notificação nos aparelhos
  | { type: 'check_origin'; onKnown?: StepTarget; onUnknown?: StepTarget } // já sabemos de onde o contato veio?
  | { type: 'set_origin'; origin: LeadOrigin; source?: string } // grava a origem (ex.: resposta de um botão)
  | { type: 'check_instagram'; onKnown?: StepTarget; onUnknown?: StepTarget } // o contato já tem @ gravado?
  | { type: 'check_name'; onKnown?: StepTarget; onUnknown?: StepTarget } // o nome do contato é confiável (formulário ou já perguntado)?
  | { type: 'goto'; target: StepTarget }
  | { type: 'ai_on'; onOff?: StepTarget } // liga a IA na conversa e o bot sai (IA desligada no canal: segue por onOff)
  | { type: 'end' }
  // Reunião (gatilho "Reunião agendada"): espera até `seconds` antes/depois do início.
  // Remarcou → vale o novo horário. Já passou ao chegar aqui → segue por onLate (pula o lembrete).
  | { type: 'wait_meeting'; seconds: number; when: 'before' | 'after'; onTime?: StepTarget; onLate?: StepTarget }
  // Depois da reunião: espera o time marcar "realizada" ou "não compareceu" (até timeoutSeconds após o fim; sem onTimeout → encerra)
  | { type: 'meeting_status'; timeoutSeconds?: number; onDone?: StepTarget; onNoShow?: StepTarget; onTimeout?: StepTarget }
  // Depois do lembrete que pede confirmação: espera a pessoa confirmar até `seconds` antes do início (remarcou → novo prazo).
  // Confirmou → onConfirm; quer remarcar ou não vai → onDecline; outra mensagem continua esperando; prazo venceu → onTimeout (vazio = encerra).
  | { type: 'wait_confirm'; seconds: number; onConfirm?: StepTarget; onDecline?: StepTarget; onTimeout?: StepTarget }
  // Depois de mandar o link de agendamento: espera a pessoa marcar a reunião, com lembretes próprios
  // (contados a partir deste passo). Agendou → onBooked; escreveu algo → onReply; sem agendar → onTimeout (vazio = encerra).
  | { type: 'wait_booking'; timeoutSeconds?: number; reminders?: Reminder[]; giveUpSeconds?: number; onBooked?: StepTarget; onReply?: StepTarget; onTimeout?: StepTarget }
  // Depois de mandar o link do Plano 90 Dias: espera o pagamento, com lembretes próprios.
  // Pagou → onPaid; escreveu algo → onReply (vazio = continua esperando); sem pagar → onTimeout (vazio = encerra).
  | { type: 'wait_payment'; timeoutSeconds?: number; reminders?: Reminder[]; giveUpSeconds?: number; onPaid?: StepTarget; onReply?: StepTarget; onTimeout?: StepTarget }
);

/** Passos que só funcionam com uma reunião na sessão. */
export const MEETING_STEPS = ['wait_meeting', 'meeting_status', 'wait_confirm'];

/** Margem para "na hora" da espera da reunião (laço de 5s, reinício do servidor). */
export const MEETING_LATE_GRACE_MS = 15 * 60_000;

/** Prazo padrão para o time marcar o status da reunião depois do fim. */
export const DEFAULT_MEETING_STATUS_TIMEOUT_S = 24 * 3600;

/** Momento da espera relativa à reunião. */
export function meetingWaitAt(startAt: Date, step: { seconds: number; when: 'before' | 'after' }) {
  return new Date(startAt.getTime() + (step.when === 'before' ? -1 : 1) * step.seconds * 1000);
}

/**
 * Resposta ao pedido de confirmação da reunião: 'yes' (vai), 'no' (não vai ou quer outro horário)
 * ou null (outro assunto: o bot continua esperando). A recusa vem antes: "ok, mas não consigo" é 'no'.
 */
export function meetingReply(answer: string | null | undefined): 'yes' | 'no' | null {
  const raw = (answer || '').trim();
  if (/^(👍|✅|👌)/u.test(raw)) return 'yes';
  const t = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/\bnao vou (faltar|perder|esquecer)\b/.test(t)) return 'yes';
  if (/\bnao (preciso|precisa|quero|vou) (remarcar|cancelar|desmarcar|adiar|mudar)\b/.test(t)) return 'yes';
  if (
    /\b(remarcar|remarca|reagendar|adiar|cancelar|cancela|desmarcar)\b/.test(t) ||
    /\b(mudar|trocar|outro|outra)\b.*\b(horario|dia|data|hora)\b/.test(t) ||
    /\bnao (vou|vai dar|posso|consigo|conseguirei|poderei|da|confirmo)\b/.test(t) ||
    /^nao( obrigad[oa])?$/.test(t)
  ) return 'no';
  if (
    /^(sim|s|ok|okay|blz|beleza|claro|certo|certeza|com certeza|fechado|combinado|perfeito|show|confirmo|confirmad[oa]|pode contar)\b/.test(t) ||
    /\b(confirmo|pode confirmar|ta confirmad[oa]|esta confirmad[oa]|vou sim|estarei|vou estar|vou participar|ate la|ate amanha)\b/.test(t)
  ) return 'yes';
  return null;
}

/** Contact.leadOrigin */
export type LeadOrigin = 'ADS' | 'ORGANIC' | 'REFERRAL' | 'OTHER';
export const LEAD_ORIGINS: LeadOrigin[] = ['ADS', 'ORGANIC', 'REFERRAL', 'OTHER'];

/**
 * Lembrete para quem não respondeu: `afterSeconds` depois que o bot começou a esperar a resposta.
 * Texto só sai com a janela de 24h aberta (senão é pulado); template sai sempre.
 */
export type Reminder = { afterSeconds: number } & (
  // buttonsText: versão para quando a pergunta tem botões ("é só tocar numa das opções 👇");
  // sem ela, `text` vale para as duas. Pergunta aberta (sem botões) sempre usa `text`.
  | { type: 'send_text'; text: string; buttonsText?: string }
  | { type: 'send_template'; templateName: string; language: string; parameterFormat?: 'POSITIONAL' | 'NAMED'; bodyText?: string; params?: { key: string; value: string }[] }
);

export interface AutomationConditions {
  onlyPhones?: string[]; // modo teste: só dispara para esses números
  reminders?: Reminder[]; // valem para toda espera por resposta do bot, em ordem de tempo
  giveUpSeconds?: number; // depois do último lembrete, quanto esperar antes do "sem resposta"
  anyHour?: boolean; // lembretes saem na hora certa mesmo de madrugada ("Esperar pagamento")
  stageId?: string; // gatilho LEAD_STAGE_ENTERED: a etapa que dispara o bot
}

/** Sem resposta depois do último lembrete: espera isso e segue pelo "sem resposta". */
export const DEFAULT_GIVE_UP_S = 2 * 24 * 3600;

/** Margem antes de a janela de 24h do WhatsApp fechar (texto livre deixa de chegar). */
export const WINDOW_MS = 24 * 3600_000 - 10 * 60_000;

/** Lembrete não sai de madrugada: entre 21h e 9h (Brasília) vai para as 9h. */
export function businessHours(d: Date) {
  const OFFSET = 3 * 3600_000;
  const local = new Date(d.getTime() - OFFSET);
  const h = local.getUTCHours();
  if (h >= 9 && h < 21) return d;
  const at = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 9, 0));
  if (h >= 21) at.setUTCDate(at.getUTCDate() + 1);
  return new Date(at.getTime() + OFFSET);
}

/** Quando o lembrete sai: fora do horário comercial vai para as 9h, a não ser que o bot libere qualquer hora. */
function reminderAt(since: Date, r: Reminder, cond: AutomationConditions) {
  const at = new Date(since.getTime() + r.afterSeconds * 1000);
  return cond.anyHour ? at : businessHours(at);
}

/**
 * Agenda de uma espera por resposta que começou em `since`: quando sai o próximo lembrete
 * (null = já saíram todos) e quando vence o "sem resposta". Com lembretes, o prazo do passo
 * só vale se for depois do último lembrete + `giveUpSeconds`.
 */
export function waitPlan(
  since: Date,
  sent: number,
  step: { timeoutSeconds?: number; alignTo?: string; alignWeekends?: boolean },
  cond: AutomationConditions,
) {
  const timeoutAt = waitUntil(since, step.timeoutSeconds || DEFAULT_REPLY_TIMEOUT_S, step.alignTo, step.alignWeekends);
  const reminders = cond.reminders ?? [];
  if (!reminders.length) return { reminderAt: null, deadline: timeoutAt };
  const at = (r: Reminder) => reminderAt(since, r, cond);
  const afterLast = at(reminders[reminders.length - 1]).getTime() + (cond.giveUpSeconds ?? DEFAULT_GIVE_UP_S) * 1000;
  return {
    reminderAt: sent < reminders.length ? at(reminders[sent]) : null,
    deadline: new Date(Math.max(timeoutAt.getTime(), afterLast)),
  };
}

/**
 * Qual lembrete sai agora: o mais recente já vencido (null = nenhum). Se vários venceram juntos
 * (lembretes ligados depois que a espera começou, servidor fora do ar), só o último sai.
 */
export function dueReminder(since: Date, sent: number, cond: AutomationConditions, now: number) {
  const reminders = cond.reminders ?? [];
  let due: number | null = null;
  for (let k = sent; k < reminders.length; k++) {
    if (reminderAt(since, reminders[k], cond).getTime() <= now) due = k;
  }
  return due;
}

/** Depois do último lembrete enviado, a pessoa tem pelo menos `giveUpSeconds` para responder. */
export function giveUpAfter(sentAt: number, cond: AutomationConditions) {
  return new Date(sentAt + (cond.giveUpSeconds ?? DEFAULT_GIVE_UP_S) * 1000);
}

/** Valida os lembretes vindos da tela (até 5, em ordem de tempo, até 30 dias). */
export function sanitizeReminders(input: any, strict = true): Reminder[] {
  if (!Array.isArray(input)) return [];
  if (input.length > 5) throw new Error('Máximo de 5 lembretes.');
  const out = input.map((r: any): Reminder => {
    const afterSeconds = Math.round(Number(r?.afterSeconds));
    if (!Number.isFinite(afterSeconds) || afterSeconds < 60 || afterSeconds > 30 * 24 * 3600) {
      throw new Error('Tempo do lembrete inválido (de 1 minuto a 30 dias).');
    }
    if (r?.type === 'send_template') {
      const templateName = String(r.templateName ?? '').trim();
      if (!templateName && strict) throw new Error('Escolha o template do lembrete.');
      return {
        afterSeconds,
        type: 'send_template',
        templateName,
        language: String(r.language || 'pt_BR'),
        parameterFormat: r.parameterFormat === 'NAMED' ? 'NAMED' : 'POSITIONAL',
        ...(typeof r.bodyText === 'string' ? { bodyText: r.bodyText } : {}),
        params: Array.isArray(r.params) ? r.params.map((p: any) => ({ key: String(p?.key ?? ''), value: String(p?.value ?? '') })) : [],
      };
    }
    const text = String(r?.text ?? '').trim();
    if (!text && strict) throw new Error('Lembrete de texto vazio.');
    const buttonsText = String(r?.buttonsText ?? '').trim().slice(0, 1024);
    return { afterSeconds, type: 'send_text', text: text.slice(0, 1024), ...(buttonsText ? { buttonsText } : {}) };
  });
  return out.sort((a, b) => a.afterSeconds - b.afterSeconds);
}

/**
 * A pessoa pediu para pular as perguntas e receber o link de agendamento ("me manda o link",
 * "quero agendar", "pode pular")? O 2º lembrete oferece isso, então o bot precisa entender.
 * Só frases claras: "marca" sozinho é a marca do cliente, "horário" aparece em resposta comum.
 */
/**
 * Mensagem pronta de quem veio do formulário do site ("acabei de preencher o formulário... Quero agendar...").
 * Não é resposta a nenhuma pergunta do bot: chega junto com o início do fluxo.
 */
export function isFormPrefill(text: string) {
  const t = (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return /acabei de preencher (o |nosso |seu )?formulario/.test(t);
}

export function wantsBookingLink(answer: string) {
  const t = (answer || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\b(nao|nem) (quero|precisa|preciso)\b/.test(t)) return false;
  return (
    /\blink\b/.test(t) ||
    /\bpul(a|ar|e|o)\b/.test(t) ||
    /\bagend(a|ar|e|o|amento)\b/.test(t) ||
    /\bmarca(r|mos)? (a |uma )?(call|reuniao|conversa|horario)\b/.test(t) ||
    /\bescolher (o |um )?horario\b/.test(t)
  );
}

/** Id do bloco próprio de quem pediu o link (mensagem e aviso diferentes do convite normal). */
export const ASKED_LINK_STEP = 'pediu_link';

/**
 * Para onde vai quem pediu o link: o bloco "pediu_link", se o bot tiver; senão o passo que manda
 * o link de agendamento (texto com /agendar/), depois de `i`. -1 = o bot não tem.
 */
export function bookingLinkStep(steps: { id?: string; type: string; text?: string }[], i: number) {
  const own = steps.findIndex((s) => s.id === ASKED_LINK_STEP);
  if (own >= 0) return own === i ? -1 : own;
  return steps.findIndex((s, n) => n > i && s.type === 'send_text' && /\/agendar\/|\{\{link_agendamento\}\}/.test(s.text ?? ''));
}

/**
 * A pessoa recusou o lembrete ("Agora não", "não tenho interesse")? Só vale para resposta a um
 * lembrete em template, que pergunta se ela ainda quer ajuda. Por isso um "não" sozinho conta.
 */
export function declinedReply(answer: string) {
  const t = (answer || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  return (
    /^agora nao\b/.test(t) ||
    /^nao( obrigad[oa])?( mesmo)?$/.test(t) ||
    /^nao quero\b/.test(t) ||
    /\bnao tenho (mais )?interesse\b/.test(t) ||
    /\bsem interesse\b/.test(t) ||
    /\bnao e o momento\b/.test(t) ||
    /\b(para|pare|parem) de (me )?(mandar|enviar|chamar)\b/.test(t)
  );
}

/** Etiqueta de quem procurou a Dua para trabalhar aqui, não para contratar. */
export const CANDIDATE_TAG = 'candidato';

/** "Primeira mensagem" e candidatura só valem para contato criado há menos que isso. */
export const NEW_CONTACT_MS = 24 * 3600_000;

export const CANDIDATE_REPLY = 'Oi, {{primeiro_nome}}! Recebemos seu material e guardamos no nosso banco de talentos 💜 Se surgir uma oportunidade com o seu perfil, a gente te chama por aqui.';

/**
 * A mensagem é de quem quer trabalhar na Dua (currículo, vaga, estágio)? Só frases claras:
 * "oportunidade", "equipe" ou "trabalhar com vocês" sozinhos também aparecem em conversa de cliente.
 * Regra conferida no histórico de mensagens de 120 dias, sem nenhum lead barrado.
 */
export function looksLikeCandidate(type: string, content: string | null | undefined) {
  const t = (content || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (type === 'DOCUMENT') return /portfolio|curricul|(^|[^a-z0-9])cv([^a-z0-9]|$)/.test(t);
  if (type !== 'TEXT') return false;
  if (/\bvagas?\b.*\b(agenda|mentoria|consultoria|turma|curso|reuniao)\b/.test(t)) return false;
  return (
    /\bcurricul(o|um)\b/.test(t) ||
    /\b(meu|meus|segue|anexo|envio|enviando) (o |os |meu |meus )?portfolios?\b/.test(t) ||
    /\bvagas? (abertas?|disponive(l|is)|de|para|pra)\b/.test(t) ||
    /\b(alguma|algum|tem|tenho|possuem|teria|teriam|ha|existe) (oportunidade de )?vagas?\b/.test(t) ||
    /\boportunidade de vaga\b/.test(t) ||
    /\b(vaga|procuro|busco|fazer|oportunidade)( de)? estagio\b/.test(t) ||
    /\boportunidades? (de (emprego|trabalho|colaboracao)|na (equipe|area|empresa|agencia))\b/.test(t) ||
    /\b(futuras|possiveis) oportunidades\b/.test(t) ||
    /\bbanco de talentos\b/.test(t) ||
    /\b(me candidatar|candidatura)\b/.test(t) ||
    /\bfazer parte (da equipe|do time|de voces)\b/.test(t) ||
    /\btrabalhar como\b/.test(t) ||
    /\b(estou procurando|procuro|busco) (um )?emprego\b/.test(t)
  );
}

/** Id do bloco de quem recusou o lembrete: agradece, marca e encerra. */
export const DECLINED_STEP = 'recusou';

export const STEP_TYPES = ['wait', 'wait_reply', 'send_text', 'send_template', 'send_buttons', 'move_stage', 'add_tag', 'notify', 'check_origin', 'check_instagram', 'check_name', 'set_origin', 'goto', 'ai_on', 'end', 'wait_booking', 'wait_payment', ...MEETING_STEPS];

/** Espera pelo agendamento sem prazo configurado: 2 dias. */
export const DEFAULT_BOOKING_TIMEOUT_S = 2 * 24 * 3600;

/** Espera por resposta sem limite configurado: 7 dias e o bot encerra. */
export const DEFAULT_REPLY_TIMEOUT_S = 7 * 24 * 3600;

export const TRIGGER_LABEL: Record<string, string> = {
  LEAD_FORM_SUBMITTED: 'Formulário do site preenchido',
  WHATSAPP_FIRST_MESSAGE: 'Primeira mensagem no WhatsApp',
  MEETING_SCHEDULED: 'Reunião agendada',
  LEAD_STAGE_ENTERED: 'Card entrou na etapa do funil',
  ABANDONED_CART: 'Carrinho abandonado',
  ORDER_DELIVERED: 'Pedido entregue',
  ORDER_PAID: 'Pagamento confirmado',
  NEW_FOLLOWER: 'Novo seguidor no Instagram',
  CONTACT_DORMANT: 'Cliente sem compra há N dias',
  CONTACT_AT_RISK: 'Cliente em risco',
};

const newId = () => `s${Math.random().toString(36).slice(2, 8)}`;

/**
 * Valida e limpa os passos vindos da tela. Lança Error com a mensagem para o usuário.
 * `strict` (bot ativo / teste) exige tudo preenchido; pausado pode ficar incompleto.
 */
export function sanitizeSteps(input: any, strict = true): AutomationStep[] {
  if (!Array.isArray(input) || input.length === 0) throw new Error('O bot precisa de pelo menos um passo.');
  // A pré-qualificação do WhatsApp em produção tem 79 passos (link, recusa, faturamento, Plano 90 dias, nome)
  if (input.length > 120) throw new Error('Máximo de 120 passos.');
  const secs = (v: any, max: number) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || n > max) throw new Error('Tempo de espera inválido.');
    return n;
  };
  const align = (s: any) => {
    const v = s?.alignTo;
    if (!v) return {};
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) throw new Error('Horário inválido (use HH:MM).');
    return { alignTo: String(v), ...(s.alignWeekends === true ? { alignWeekends: true } : {}) };
  };

  // Ids primeiro, para validar os desvios
  const ids: string[] = [];
  for (const s of input) {
    let id = typeof s?.id === 'string' && /^[\w-]{1,40}$/.test(s.id) ? s.id : newId();
    while (ids.includes(id)) id = newId();
    ids.push(id);
  }
  const target = (v: any): StepTarget => {
    if (!v) return undefined;
    const t = String(v);
    if (t === 'end' || ids.includes(t)) return t;
    if (strict) throw new Error('Um desvio aponta para um passo que não existe mais.');
    return undefined;
  };
  // Só grava o campo de desvio quando ele existe
  const opt = (key: string, v: any) => {
    const t = target(v);
    return t ? { [key]: t } : {};
  };

  const buttonsOf = (list: any) => {
    const buttons = (Array.isArray(list) ? list : [])
      .map((b: any) => ({ title: String(b?.title ?? '').trim(), ...opt('goto', b?.goto) }))
      .filter((b: any) => b.title || !strict);
    if (buttons.some((b: any) => b.title.length > 20)) throw new Error('Texto do botão com mais de 20 caracteres (limite do WhatsApp).');
    if (new Set(buttons.map((b: any) => b.title.toLowerCase())).size !== buttons.length) throw new Error('Botões repetidos.');
    return buttons;
  };

  return input.map((s: any, i: number): AutomationStep => {
    const base: { id: string; name?: string; pos?: StepPos } = { id: ids[i] };
    const name = String(s?.name ?? '').trim().slice(0, 60);
    if (name) base.name = name;
    const x = Number(s?.pos?.x), y = Number(s?.pos?.y);
    if (Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1e6 && Math.abs(y) < 1e6) base.pos = { x: Math.round(x), y: Math.round(y) };
    switch (s?.type) {
      case 'wait':
        return { ...base, type: 'wait', seconds: secs(s.seconds, 30 * 24 * 3600), ...align(s) };
      case 'wait_reply':
        return {
          ...base,
          type: 'wait_reply',
          ...(s.captureInstagram ? { captureInstagram: true } : {}),
          ...(s.captureName ? { captureName: true } : {}),
          ...(s.classifyOrigin ? { classifyOrigin: true } : {}),
          ...(s.timeoutSeconds ? { timeoutSeconds: secs(s.timeoutSeconds, 90 * 24 * 3600) } : {}),
          ...align(s),
          ...(Array.isArray(s.buttons) && s.buttons.length ? { buttons: buttonsOf(s.buttons).slice(0, 10) } : {}),
          ...opt('onReply', s.onReply),
          ...opt('onTimeout', s.onTimeout),
        };
      case 'send_text': {
        const text = String(s.text ?? '').trim();
        if (!text && strict) throw new Error('Mensagem de texto vazia.');
        return { ...base, type: 'send_text', text: text.slice(0, 4096) };
      }
      case 'send_template': {
        const templateName = String(s.templateName ?? '').trim();
        if (!templateName && strict) throw new Error('Escolha o template do WhatsApp.');
        return {
          ...base,
          type: 'send_template',
          templateName,
          language: String(s.language || 'pt_BR'),
          parameterFormat: s.parameterFormat === 'NAMED' ? 'NAMED' : 'POSITIONAL',
          bodyText: typeof s.bodyText === 'string' ? s.bodyText : undefined,
          params: Array.isArray(s.params)
            ? s.params.map((p: any) => ({ key: String(p?.key ?? ''), value: String(p?.value ?? '') }))
            : [],
        };
      }
      case 'wait_payment':
        return {
          ...base,
          type: 'wait_payment',
          ...(s.timeoutSeconds ? { timeoutSeconds: secs(s.timeoutSeconds, 30 * 24 * 3600) } : {}),
          reminders: sanitizeReminders(s.reminders, strict),
          ...(s.giveUpSeconds ? { giveUpSeconds: secs(s.giveUpSeconds, 30 * 24 * 3600) } : {}),
          ...opt('onPaid', s.onPaid),
          ...opt('onReply', s.onReply),
          ...opt('onTimeout', s.onTimeout),
        };
      case 'send_buttons': {
        const text = String(s.text ?? '').trim();
        if (!text && strict) throw new Error('Mensagem com botões sem texto.');
        if (text.length > 1024) throw new Error('A mensagem com botões passa de 1024 caracteres.');
        const buttons = buttonsOf(s.buttons);
        if (strict && (buttons.length < 1 || buttons.length > 3)) throw new Error('Use de 1 a 3 botões.');
        return {
          ...base,
          type: 'send_buttons',
          text,
          buttons: buttons.slice(0, 3),
          ...opt('onOther', s.onOther),
          ...(s.timeoutSeconds ? { timeoutSeconds: secs(s.timeoutSeconds, 90 * 24 * 3600) } : {}),
          ...align(s),
          ...opt('onTimeout', s.onTimeout),
        };
      }
      case 'move_stage':
        if (!s.stageId && !s.stageName && strict) throw new Error('Escolha a etapa do funil.');
        return { ...base, type: 'move_stage', ...(s.stageId ? { stageId: String(s.stageId) } : {}), ...(s.stageName ? { stageName: String(s.stageName) } : {}) };
      case 'add_tag': {
        const tag = String(s.tag ?? '').trim().slice(0, 60);
        if (!tag && strict) throw new Error('Etiqueta vazia.');
        return { ...base, type: 'add_tag', tag };
      }
      case 'notify': {
        const text = String(s.text ?? '').trim();
        if (!text && strict) throw new Error('Aviso para o time sem texto.');
        const to = String(s.to ?? '').trim().slice(0, 40);
        return { ...base, type: 'notify', text: text.slice(0, 2000), ...(to ? { to } : {}) };
      }
      case 'check_origin':
        return { ...base, type: 'check_origin', ...opt('onKnown', s.onKnown), ...opt('onUnknown', s.onUnknown) };
      case 'check_instagram':
        return { ...base, type: 'check_instagram', ...opt('onKnown', s.onKnown), ...opt('onUnknown', s.onUnknown) };
      case 'check_name':
        return { ...base, type: 'check_name', ...opt('onKnown', s.onKnown), ...opt('onUnknown', s.onUnknown) };
      case 'set_origin': {
        if (!LEAD_ORIGINS.includes(s.origin)) throw new Error('Escolha a origem do contato.');
        const source = String(s.source ?? '').trim().toLowerCase().slice(0, 40);
        return { ...base, type: 'set_origin', origin: s.origin, ...(source ? { source } : {}) };
      }
      case 'goto': {
        const t = target(s.target);
        if (!t && strict) throw new Error('Escolha para qual passo o bot vai.');
        return { ...base, type: 'goto', target: t };
      }
      case 'ai_on':
        return { ...base, type: 'ai_on', ...opt('onOff', s.onOff) };
      case 'end':
        return { ...base, type: 'end' };
      case 'wait_meeting':
        return {
          ...base,
          type: 'wait_meeting',
          seconds: secs(s.seconds, 30 * 24 * 3600),
          when: s.when === 'after' ? 'after' : 'before',
          ...opt('onTime', s.onTime),
          ...opt('onLate', s.onLate),
        };
      case 'meeting_status':
        return {
          ...base,
          type: 'meeting_status',
          ...(s.timeoutSeconds ? { timeoutSeconds: secs(s.timeoutSeconds, 30 * 24 * 3600) } : {}),
          ...opt('onDone', s.onDone),
          ...opt('onNoShow', s.onNoShow),
          ...opt('onTimeout', s.onTimeout),
        };
      case 'wait_confirm':
        return {
          ...base,
          type: 'wait_confirm',
          seconds: secs(s.seconds, 30 * 24 * 3600),
          ...opt('onConfirm', s.onConfirm),
          ...opt('onDecline', s.onDecline),
          ...opt('onTimeout', s.onTimeout),
        };
      case 'wait_booking':
        return {
          ...base,
          type: 'wait_booking',
          ...(s.timeoutSeconds ? { timeoutSeconds: secs(s.timeoutSeconds, 30 * 24 * 3600) } : {}),
          reminders: sanitizeReminders(s.reminders, strict),
          ...(s.giveUpSeconds ? { giveUpSeconds: secs(s.giveUpSeconds, 30 * 24 * 3600) } : {}),
          ...opt('onBooked', s.onBooked),
          ...opt('onReply', s.onReply),
          ...opt('onTimeout', s.onTimeout),
        };
      default:
        throw new Error(`Passo desconhecido: ${s?.type}`);
    }
  });
}

/** Frase do modelo de venda do formulário, para "Vi aqui que vocês vendem {{canal_venda}}". */
export function salesChannelPhrase(model: string | null | undefined) {
  const m = (model || '').toLowerCase();
  if (!m) return '';
  if (m.includes('instagram') || m.includes('whatsapp')) return 'pelo Instagram e WhatsApp';
  if (m.includes('e-commerce') || m.includes('ecommerce') || m.includes('site')) return 'pelo site de vocês';
  if (m.includes('física') || m.includes('fisica')) return 'na loja física e online';
  if (m.includes('atacado')) return 'no atacado';
  if (m.includes('marketplace')) return 'em marketplaces';
  return '';
}

/**
 * Fim de uma espera: `seconds` a partir de `from` e, com `alignTo`, empurrado para o
 * próximo dia útil (seg–sex) nesse horário de Brasília (UTC-3, sem horário de verão).
 * Com `weekends`, vale qualquer dia (sábado e domingo também).
 */
export function waitUntil(from: Date, seconds: number, alignTo?: string, weekends = false) {
  const end = new Date(from.getTime() + seconds * 1000);
  if (!alignTo) return end;
  const [h, m] = alignTo.split(':').map(Number);
  const OFFSET = 3 * 3600_000;
  const local = new Date(end.getTime() - OFFSET); // relógio de Brasília nos campos UTC
  const at = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m));
  if (at < local) at.setUTCDate(at.getUTCDate() + 1);
  while (!weekends && (at.getUTCDay() === 0 || at.getUTCDay() === 6)) at.setUTCDate(at.getUTCDate() + 1);
  return new Date(at.getTime() + OFFSET);
}

/** Destino de uma resposta em "Aguardar resposta": o botão do template que ela tocou ou, senão, onReply. */
export function waitReplyTarget(step: { buttons?: { title: string; goto?: StepTarget }[]; onReply?: StepTarget }, answer: string): StepTarget {
  const chosen = step.buttons?.find((b) => sameAnswer(b.title, answer));
  return chosen ? chosen.goto : step.onReply;
}

/** Compara a resposta com o texto do botão ignorando maiúsculas, acentos, emoji e pontuação. */
export function sameAnswer(a: string, b: string) {
  const norm = (s: string) =>
    (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return !!norm(a) && norm(a) === norm(b);
}

/**
 * Textos prontos dos links de WhatsApp (wa.me/…?text=…): cada link abre a conversa com uma
 * frase que diz de onde a pessoa veio. Só reconhece essas frases, não adivinha.
 */
const ORIGIN_PHRASES: { re: RegExp; origin: LeadOrigin; utmSource: string; utmMedium: string }[] = [
  { re: /\bvim pelo instagram\b/, origin: 'ORGANIC', utmSource: 'instagram', utmMedium: 'bio' },
  { re: /\bvim pelo site\b/, origin: 'ORGANIC', utmSource: 'site', utmMedium: 'botao_whatsapp' },
  { re: /\bvi o anuncio\b/, origin: 'ADS', utmSource: 'anuncio', utmMedium: 'link_whatsapp' },
  { re: /\b(fui indicad[oa]|me indicaram|me indicou|vim por indicacao)\b/, origin: 'REFERRAL', utmSource: 'indicacao', utmMedium: 'whatsapp' },
];

export function originFromText(text: string | null | undefined) {
  const t = (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const hit = ORIGIN_PHRASES.find((p) => p.re.test(t));
  return hit ? { leadOrigin: hit.origin, utmSource: hit.utmSource, utmMedium: hit.utmMedium } : null;
}

/** Origem lida de uma resposta livre à pergunta "como você conheceu a Dua?". */
export type AnsweredOrigin = { origin: LeadOrigin; source: string };

/**
 * Resposta aberta → origem, por palavras. A ordem decide quando a pessoa cita mais de uma coisa:
 * anúncio > IA > indicação > Google > Instagram ("o chat me recomendou" é IA, não indicação).
 */
const ANSWER_ORIGINS: { re: RegExp; origin: LeadOrigin; source: string }[] = [
  { re: /\b(anuncio|anuncios|propaganda|patrocinad[oa]|impulsionad[oa]|ads?)\b/, origin: 'ADS', source: 'meta_ads' },
  { re: /\b(chat ?gpt|gpt|chat|openai|(?:pela|na|numa|uma|com|a|pra|pro|da|no) ia|inteligencia artificial|gemini|perplexity|claude|copilot)\b/, origin: 'ORGANIC', source: 'chatgpt' },
  { re: /\b(indic\w*|recomend\w*|amig[oa]s?|conhecid[oa]s?|me passou|me passaram|falou de voces|falaram de voces)\b/, origin: 'REFERRAL', source: 'indicacao' },
  { re: /\b(google|pesquis\w*|busquei|procurei)\b/, origin: 'ORGANIC', source: 'google' },
  { re: /\b(tik ?tok)\b/, origin: 'ORGANIC', source: 'tiktok' },
  { re: /\b(insta|instagram|ig|reels?|post|posts|perfil|story|stories|feed|explorar)\b/, origin: 'ORGANIC', source: 'instagram' },
];

export function originFromAnswer(text: string | null | undefined): AnsweredOrigin | null {
  const t = (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const hit = ANSWER_ORIGINS.find((p) => p.re.test(t));
  return hit ? { origin: hit.origin, source: hit.source } : null;
}

/** Categorias que a IA pode devolver quando nenhuma palavra bateu. */
export const AI_ORIGINS: Record<string, AnsweredOrigin | null> = {
  anuncio: { origin: 'ADS', source: 'meta_ads' },
  chatgpt: { origin: 'ORGANIC', source: 'chatgpt' },
  indicacao: { origin: 'REFERRAL', source: 'indicacao' },
  google: { origin: 'ORGANIC', source: 'google' },
  instagram: { origin: 'ORGANIC', source: 'instagram' },
  outra: { origin: 'OTHER', source: 'outra' },
  nao_respondeu: null,
};

/** Origem por extenso para {{origem}} nos textos e avisos. */
export function originLabel(c: { leadOrigin: string | null; utmSource: string | null; adHeadline?: string | null }) {
  const src = (c.utmSource || '').toLowerCase();
  switch (c.leadOrigin) {
    case 'ADS': return c.adHeadline ? `Anúncio — ${c.adHeadline}` : src === 'meta_ads' ? 'Anúncio da Meta' : 'Anúncio';
    case 'REFERRAL': return 'Indicação';
    case 'ORGANIC': return src.includes('instagram') ? 'Instagram' : src === 'site' ? 'Site' : src === 'chatgpt' ? 'ChatGPT / IA'
      : src === 'google' ? 'Google' : src === 'tiktok' ? 'TikTok' : 'Orgânico';
    case 'OTHER': return 'Outra';
    default: return 'não informada';
  }
}

const NOT_A_HANDLE = new Set([
  'agora', 'nao', 'nem', 'sim', 'ola', 'opa', 'oii', 'oie', 'nope', 'ainda', 'tenho', 'temos', 'nenhum', 'nenhuma', 'link', 'beleza', 'blz',
  'certo', 'claro', 'instagram', 'insta', 'obrigado', 'obrigada', 'bom', 'boa', 'isso', 'pode', 'vou', 'depois', 'tbm', 'sei', 'hmm',
]);
const IG_PATHS = new Set(['p', 'reel', 'reels', 'stories', 'explore', 'tv', 'accounts']);

/**
 * O @ do Instagram numa resposta à pergunta "qual o @ da sua marca?": link do perfil, @menção
 * ou uma palavra só com cara de usuário. Frase solta ("ainda não tenho", "Francine Brand") → null.
 */
export function extractInstagramHandle(text: string): string | null {
  const t = String(text ?? '').trim();
  const clean = (h: string) => h.replace(/\.+$/, '').toLowerCase() || null;
  const url = t.match(/instagram\.com\/([a-z0-9._]{1,30})/i);
  if (url) return IG_PATHS.has(url[1].toLowerCase()) ? null : clean(url[1]);
  const at = t.match(/(?:^|[^\w.])@([a-z0-9._]{1,30})/i);
  if (at) return clean(at[1]);
  if (!/^[a-z0-9._]{3,30}$/i.test(t) || !/[a-z]/i.test(t) || /\.(com|net|org|br|store)(\.|$)/i.test(t)) return null;
  return NOT_A_HANDLE.has(t.toLowerCase()) ? null : clean(t);
}

/** Início da nota que o bot grava ao saber o nome; também marca o nome como confirmado. */
export const NAME_NOTE_PREFIX = 'Nome informado pelo bot:';

/**
 * O nome do contato é confiável sem perguntar? Veio do formulário do site (e-mail, modelo de venda,
 * faturamento ou etiqueta "trafego-pago"). O nome do perfil do WhatsApp/Instagram não conta:
 * costuma ser apelido, marca ou @ ("silvatecoo", "MODA CRM PLUS feminina").
 */
export function nameFromForm(c: { email?: string | null; saleModel?: string | null; monthlyRevenue?: string | null; tags?: string[] | null }) {
  return !!(c.email?.trim() || c.saleModel?.trim() || c.monthlyRevenue?.trim() || c.tags?.includes('trafego-pago'));
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Palavras que não são nome: resposta que contém uma delas não é "só o nome". */
const NOT_A_NAME = new Set(`
  oi ola opa oie oii eai ei hey bom boa dia tarde noite tudo bem sim nao ok okay beleza blz certo claro obrigado obrigada valeu
  pode podem quero queria gostaria preciso quanto custa preco valor valores orcamento informacao informacoes duvida ajuda
  instagram insta ig anuncio anuncios google chatgpt chat gpt ia tiktok facebook face site indicacao indicaram amigo amiga
  vi vim no na nos nas pelo pela por pra pro para com sem um uma uns umas o a os as e ou mas que qual quem como onde quando porque pq
  eu voce voces vc vcs ele ela eles elas meu minha nosso nossa seu sua aqui ali la isso esse essa este esta
  marca loja moda store shop oficial boutique atelie confeccoes confeccao modas roupas acessorios brand
  nome chamo chama sou e ja ainda agora depois hoje ontem amanha sei talvez
  audio imagem foto video figurinha documento
`.trim().split(/\s+/));

/** Partículas que podem ficar no meio de um nome ("Ana de Souza"). */
const NAME_PARTICLES = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);

/** Frases que apresentam o nome: "me chamo Ana", "meu nome é Ana", "pode me chamar de Ana", "sou a Ana". */
const NAME_INTRO = /(?:^|[\s,.!])(?:me chamo|meu nome (?:e|eh)|pode(?:s)? me chamar de|podem me chamar de|me chama de|me chamam de|(?:eu )?sou (?:o |a )?|aqui (?:e|eh) (?:o |a )?|(?:e|eh) (?:o |a ))\s*([^\n,.!?;:()]+)/;

const GREETING = /^(?:(?:oi+e?|ola|opa|eai|ei|hey|bom dia|boa tarde|boa noite|tudo bem|tudo bom)[\s,.!?]*)+/;

/**
 * Nome da pessoa numa resposta à pergunta "como posso te chamar?". Aceita "Ana", "ana paula",
 * "Oi! Me chamo Ana", "Pode me chamar de Ju 😊". Frase que não é nome ("Vi no Instagram",
 * "quanto custa?") → null, e o bot não grava nada. Devolve com maiúsculas ("Ana Paula").
 */
export function extractPersonName(text: string | null | undefined): string | null {
  const raw = String(text ?? '').replace(/[\p{Extended_Pictographic}‍️]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!raw || raw.length > 80 || /^\[.*\]$/.test(raw) || /\d|@|https?:/.test(raw)) return null;
  // Trabalha no texto sem acento, mas devolve as letras originais (mesmo tamanho: NFC → sem marcas)
  const orig = raw.normalize('NFC');
  const plain = norm(orig);
  if (plain.length !== orig.length) return null;

  let start = 0;
  const intro = plain.match(NAME_INTRO);
  if (intro && intro.index !== undefined) start = plain.indexOf(intro[1], intro.index);
  else {
    const g = plain.match(GREETING);
    if (g) start = g[0].length;
  }
  const rest = orig.slice(start);
  const piece = rest.split(/[\n,.!?;:()]/)[0].trim();
  // Sem frase de apresentação, a resposta inteira tem de ser só o nome
  if (!intro && piece.length !== rest.replace(/[\s.!?]+$/, '').trim().length) return null;

  const words = piece.split(' ').filter(Boolean);
  if (!words.length || words.length > 4) return null;
  if (!words.every((w) => /^[\p{L}][\p{L}'-]*$/u.test(w))) return null;
  const first = norm(words[0]);
  if (first.length < 2 || NOT_A_NAME.has(first) || NAME_PARTICLES.has(first)) return null;
  if (words.some((w, k) => k > 0 && !NAME_PARTICLES.has(norm(w)) && NOT_A_NAME.has(norm(w)))) return null;
  if (NAME_PARTICLES.has(norm(words[words.length - 1]))) return null;
  // Tudo em maiúsculas com mais de uma palavra parece marca ("MODA CRM PLUS")
  if (words.length > 1 && words.every((w) => w.length > 1 && w === w.toUpperCase())) return null;

  return words
    .map((w) => (NAME_PARTICLES.has(norm(w)) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ');
}

/**
 * Variáveis dos textos: {{nome}}, {{primeiro_nome}} e as extras (canal_venda, faturamento, respostas…).
 * Nome de empresa não vira saudação: sem nome de pessoa, {{nome}} sai vazio e o fillVars
 * tira o nome da frase ("Oi, {{primeiro_nome}}!" vira "Oi!"), nunca "Oi, Glamfitx!".
 */
export function varsOf(
  name: string | null,
  phone: string | null,
  extra: Record<string, string> = {},
  companyName?: string | null,
): Record<string, string> {
  const clean = (name || '').trim();
  const first = clean && clean !== phone ? greetingFirstName(clean, companyName) : null;
  const person = first ? splitPersonCompany(clean).person : '';
  return { nome: person, primeiro_nome: first ?? '', ...extra };
}

/**
 * Preenche as variáveis conhecidas. A linha com uma variável vazia sai do texto
 * (ex.: "Vi aqui que vocês vendem {{canal_venda}}." some quando o form não trouxe o modelo).
 */
export function fillVars(text: string, vars: Record<string, string>) {
  return (text || '')
    // Nome vazio de propósito (ainda não confirmado): tira o nome sem apagar a linha.
    // No começo da frase leva junto a vírgula de depois ("{{primeiro_nome}}, se preferir" → "Se preferir")…
    .replace(/(^|[\n.!?]\s*)\{\{\s*(primeiro_nome|nome)\s*\}\}\s*[,:]?\s*(\S?)/gi, (all, pre, k, next) =>
      (vars[String(k).toLowerCase()] === '' ? pre + next.toUpperCase() : all))
    // …no meio, a vírgula de antes ("Oi, {{primeiro_nome}}!" → "Oi!")
    .replace(/(,\s*|\s+)?\{\{\s*(primeiro_nome|nome)\s*\}\}/gi, (all, _pre, k) => (vars[String(k).toLowerCase()] === '' ? '' : all))
    .split('\n')
    .flatMap((line) => {
      let empty = false;
      const out = line.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, k) => {
        const key = String(k).toLowerCase();
        if (!(key in vars)) return all;
        if (!vars[key]) empty = true;
        return vars[key];
      });
      return empty ? [] : [out];
    })
    .join('\n');
}
