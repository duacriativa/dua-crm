/**
 * A Duda oferecendo horários na conversa (em vez de mandar o link da agenda) e marcando
 * a reunião quando o cliente escolhe. Funções puras: o serviço busca a agenda e grava.
 */

export interface AiSlot {
  /** Código curto que a IA usa na marcação (H1, H2…). */
  id: string;
  startAt: string;
  label: string;
}

export const BOOK_TAG = 'MARCAR';
const BOOK_RE = /\[\s*MARCAR\s*:\s*(H\d{1,2})(?:\s+([^\s\]]+@[^\s\]]+))?\s*\]/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const localHour = (iso: string, timeZone: string) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso)));

/** "quinta, 18/12, às 10h" / "às 14h30". */
export function slotLabel(iso: string, timeZone: string): string {
  const d = new Date(iso);
  const weekday = new Intl.DateTimeFormat('pt-BR', { timeZone, weekday: 'long' }).format(d).replace('-feira', '');
  const day = new Intl.DateTimeFormat('pt-BR', { timeZone, day: '2-digit', month: '2-digit' }).format(d);
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(d).split(':');
  return `${weekday}, ${day}, às ${Number(h)}h${m === '00' ? '' : m}`;
}

/**
 * Escolhe poucos horários bons para oferecer: nos 2 primeiros dias livres, um de manhã e um à tarde.
 * Completa com o que sobrar se faltar. `days` vem da agenda (data → horários livres em ISO).
 */
export function pickAiSlots(days: Record<string, string[]>, timeZone: string, max = 4): AiSlot[] {
  const dates = Object.keys(days).sort().filter((d) => days[d]?.length);
  const chosen: string[] = [];
  for (const date of dates.slice(0, 2)) {
    const list = days[date];
    const morning = list.find((s) => localHour(s, timeZone) < 12);
    const afternoon = list.find((s) => localHour(s, timeZone) >= 13);
    for (const s of [morning, afternoon]) if (s && !chosen.includes(s)) chosen.push(s);
  }
  for (const date of dates) {
    for (const s of days[date]) {
      if (chosen.length >= max) break;
      if (!chosen.includes(s) && !chosen.some((c) => c.slice(0, 10) === s.slice(0, 10) && Math.abs(Date.parse(c) - Date.parse(s)) < 3 * 3600_000)) chosen.push(s);
    }
  }
  return chosen.slice(0, max).sort().map((startAt, i) => ({ id: `H${i + 1}`, startAt, label: slotLabel(startAt, timeZone) }));
}

/** Instruções da agenda para o prompt da resposta (muda a cada resposta, por isso fica fora do system). */
export function bookingPrompt(opts: { slots: AiSlot[]; bookingUrl: string; scheduledLabel?: string | null }): string {
  if (opts.scheduledLabel) {
    return `\n\nAgenda: o cliente já tem reunião marcada com o Daniel para ${opts.scheduledLabel}. Não ofereça horários nem mande link de agendamento; se ele quiser mudar, diga que pode remarcar pelo link que chegou na confirmação. A qualificação acabou: não faça pergunta nova de qualificação nem deixe tarefa para ele pensar antes da reunião. Responda só o que ele perguntar e, se for o caso, confirme o dia e a hora em um balão curto.`;
  }
  if (!opts.slots.length) return '';
  return [
    '',
    '',
    'Agenda do Daniel (horários livres de verdade para a reunião de 45 min por vídeo):',
    ...opts.slots.map((s) => `${s.id}: ${s.label}`),
    'Como usar a agenda:',
    '- Quando o roteiro mandar convidar para a reunião com o Daniel, não mande o link de agendamento. Ofereça 2 desses horários, de dias diferentes, e pergunte qual fica melhor.',
    '- Se o cliente escolher um dos horários, peça o e-mail dele para mandar o convite do Meet.',
    `- Quando tiver o horário escolhido e o e-mail, comece a resposta com [${BOOK_TAG}:H1 email@dele.com], usando o código do horário escolhido. Se ele não quiser passar e-mail, use só [${BOOK_TAG}:H1]. Depois confirme em um balão curto o dia e a hora, sem mandar link, e pare por aí: nada de pergunta nova de qualificação nem de tarefa para ele pensar antes da reunião.`,
    '- Se nenhum horário servir, ofereça outros desta lista. Se ainda assim não der, mande o link para ele escolher: ' + opts.bookingUrl,
    '- Nunca marque um horário que o cliente não escolheu, nem um que não esteja nesta lista.',
    '- Os códigos (H1, H2…) são só para a marcação: para o cliente, escreva o dia e a hora.',
  ].join('\n');
}

/** Tira a marcação da resposta da IA e devolve o horário (e o e-mail) escolhido. */
export function extractBooking(text: string): { text: string; slotId: string | null; email: string | null } {
  const raw = text || '';
  const m = raw.match(BOOK_RE);
  if (!m) return { text: raw, slotId: null, email: null };
  const email = m[2] && EMAIL_RE.test(m[2]) ? m[2].toLowerCase() : null;
  return { text: raw.replace(BOOK_RE, '').replace(/^\s+/, ''), slotId: m[1].toUpperCase(), email };
}
