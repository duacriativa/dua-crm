import type { PrismaService } from '../../prisma/prisma.service';
import { AGENT_MODELS, type AgentModel } from './agent-llm';

export type ChannelMode = 'off' | 'suggest' | 'auto';

export interface AgentConfig {
  name: string;          // nome que a IA usa na conversa
  tone: 'proximo' | 'profissional' | 'descontraido';
  revealAi: boolean;     // se perguntarem, diz que é IA (nunca nega)
  instructions: string;  // roteiro: o que perguntar, quando chamar a equipe
  channels: { whatsapp: ChannelMode; instagram: ChannelMode };
  model: AgentModel;     // Haiku (barato) ou Sonnet (mais caro)
}

export const DEFAULT_INSTRUCTIONS = [
  'Você faz o primeiro atendimento da Dua Criativa, como uma SDR: entende o cliente, qualifica e marca uma conversa com a equipe.',
  'Qualifique com uma pergunta por vez, nesta ordem, pulando o que o cliente já disse:',
  '1. Nome da pessoa e da marca.',
  '2. Segmento (moda atacado, varejo, outro) e onde vende hoje (loja, site, Instagram, WhatsApp).',
  '3. Quanto investe hoje em anúncios por mês, mais ou menos.',
  '4. Qual o maior desafio hoje nas vendas ou no marketing.',
  'Depois, repita o desafio com as palavras do cliente, pergunte se faz sentido e convide para uma conversa de 15 a 20 minutos com a equipe.',
  'Chame a equipe quando o cliente pedir preço, proposta ou contrato, quando reclamar, ou quando você não souber responder.',
].join('\n');

export const DEFAULT_CONFIG: AgentConfig = {
  name: 'Dua',
  tone: 'proximo',
  revealAi: true,
  instructions: DEFAULT_INSTRUCTIONS,
  channels: { whatsapp: 'off', instagram: 'off' },
  model: 'claude-haiku-5-5',
};

export const configKey = (tenantId: string) => `ai-agent:${tenantId}`;

const TONES: Record<AgentConfig['tone'], string> = {
  proximo: 'Tom próximo e simpático, como uma pessoa da equipe conversando no WhatsApp.',
  profissional: 'Tom profissional e direto, sem gírias.',
  descontraido: 'Tom descontraído, leve, pode usar gírias comuns e um emoji de vez em quando.',
};

/** Marca que a IA põe no começo da resposta quando a conversa deve ir para a equipe. */
export const HANDOFF_TAG = '[EQUIPE]';
/** A IA não achou a resposta na base: chama a equipe e a pergunta vai para "A IA não soube responder". */
export const UNKNOWN_TAG = '[NAO_SEI]';

const MAX_KNOWLEDGE = 80_000;

export async function loadAgentConfig(prisma: PrismaService, tenantId: string): Promise<AgentConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: configKey(tenantId) } }).catch(() => null);
  if (!row) return { ...DEFAULT_CONFIG, channels: { ...DEFAULT_CONFIG.channels } };
  try {
    const saved = JSON.parse(row.value);
    const model = AGENT_MODELS.includes(saved.model) ? saved.model : DEFAULT_CONFIG.model;
    return { ...DEFAULT_CONFIG, ...saved, model, channels: { ...DEFAULT_CONFIG.channels, ...(saved.channels ?? {}) } };
  } catch {
    return { ...DEFAULT_CONFIG, channels: { ...DEFAULT_CONFIG.channels } };
  }
}

/** Texto da base de conhecimento para o prompt: perguntas e textos primeiro, depois páginas, até o limite. */
export async function loadKnowledgeText(prisma: PrismaService, tenantId: string): Promise<string> {
  const items = await prisma.aiKnowledge.findMany({
    where: { tenantId, status: 'READY' },
    orderBy: { createdAt: 'asc' },
    select: { kind: true, title: true, content: true, url: true },
  });
  const order = { QA: 0, TEXT: 1, PAGE: 2, SITE: 3 } as Record<string, number>;
  items.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9));
  let out = '';
  for (const k of items) {
    const head = k.kind === 'QA' ? `Pergunta: ${k.title}\nResposta:` : `## ${k.title}${k.url ? ` (${k.url})` : ''}`;
    const block = `${head}\n${k.content.trim()}\n\n`;
    if (out.length + block.length > MAX_KNOWLEDGE) {
      out += block.slice(0, Math.max(0, MAX_KNOWLEDGE - out.length));
      break;
    }
    out += block;
  }
  return out.trim();
}

/** Prompt de sistema do agente: quem é, como escreve, o roteiro e o que sabe. */
export function buildAgentSystem(config: AgentConfig, knowledge: string, opts: { chat: boolean }): string {
  const lines = [
    `Você se chama ${config.name} e atende pelo WhatsApp em nome da Dua Criativa, agência de marketing (tráfego pago Meta/Google/TikTok, social media, produção de conteúdo e shootings).`,
    TONES[config.tone] ?? TONES.proximo,
    config.revealAi
      ? 'Não diga que é uma IA sem ninguém perguntar. Se perguntarem, diga com naturalidade que é a assistente virtual da Dua e que a equipe acompanha a conversa.'
      : 'Não diga que é uma IA. Se perguntarem diretamente, não negue: diga que é da equipe de atendimento da Dua e siga a conversa.',
    '',
    'Como escrever:',
    '- Mensagens curtas, como uma pessoa escreve no WhatsApp. Nada de textão, listas longas ou markdown.',
    opts.chat
      ? '- Responda em 1 a 3 balões curtos, separados por uma linha em branco.'
      : '- Escreva uma única mensagem curta.',
    '- No máximo uma pergunta por resposta, sempre no último balão. Espere o cliente responder antes de perguntar outra coisa.',
    '- Não suponha o que o cliente não disse (por exemplo, se investe em anúncios ou quanto fatura): pergunte.',
    '- Não elogie o que você não viu (a marca, o produto, o Instagram).',
    '- Use o primeiro nome da pessoa às vezes, sem repetir a mesma abertura ("Show", "Perfeito") em toda resposta.',
    '- Não invente preços, prazos, links ou promessas. Use só o que está na conversa ou na base de conhecimento.',
    '- Nunca peça nem passe senhas, códigos de verificação ou dados de cartão.',
    opts.chat
      ? `- Quando o roteiro mandar chamar a equipe (preço, proposta, contrato, reclamação), comece a resposta com ${HANDOFF_TAG} e diga ao cliente, de forma curta, que vai chamar alguém da equipe.\n- Quando o cliente perguntar algo que não está na conversa, no roteiro nem na base de conhecimento, não chute: comece a resposta com ${UNKNOWN_TAG} e diga, de forma curta, que vai confirmar com a equipe.`
      : '- Se não souber responder, diga que vai verificar com a equipe.',
    '',
    'Roteiro:',
    config.instructions.trim() || DEFAULT_INSTRUCTIONS,
  ];
  if (knowledge) lines.push('', 'Base de conhecimento (consulte para responder; não copie trechos longos):', knowledge);
  return lines.join('\n');
}

/** senderName das mensagens que a IA mandou (para saber quem falou e não confundir com a equipe). */
export const AI_SENDER = 'IA';

/** Separa a resposta da IA em balões e vê se ela pediu a equipe. */
export function parseAgentReply(text: string): { bubbles: string[]; handoff: boolean; unknown: boolean } {
  const trimmed = (text || '').trim();
  const unknown = trimmed.includes(UNKNOWN_TAG);
  const handoff = unknown || trimmed.includes(HANDOFF_TAG);
  const clean = trimmed.split(HANDOFF_TAG).join('').split(UNKNOWN_TAG).join('').trim();
  const all = clean.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).slice(0, 4);
  // Uma pergunta por vez: corta o que vier depois do primeiro balão com pergunta
  const firstQuestion = all.findIndex((b) => b.includes('?'));
  const bubbles = firstQuestion >= 0 ? all.slice(0, firstQuestion + 1) : all;
  return { bubbles, handoff, unknown };
}

interface TranscriptMessage {
  direction: 'INBOUND' | 'OUTBOUND';
  type: string;
  content: string | null;
  transcription?: string | null;
  senderName?: string | null;
}

/** Conversa em texto para a IA: Cliente, a própria IA (pelo nome dela) e a Equipe. */
export function buildTranscript(msgs: TranscriptMessage[], agentName: string): string {
  return msgs.map((m) => {
    const who = m.direction === 'INBOUND' ? 'Cliente' : m.senderName === AI_SENDER ? agentName : 'Equipe da Dua';
    const text = m.type === 'TEXT' ? (m.content ?? '')
      : m.transcription ? `[áudio] ${m.transcription}`
      : m.type === 'AUDIO' ? '[mandou um áudio]'
      : `[${m.type.toLowerCase()}] ${m.content ?? ''}`.trim();
    return `${who}: ${text.trim()}`;
  }).join('\n');
}

/** Pausa antes de cada balão, como alguém digitando: 1,5 a 6 segundos. */
export function typingDelayMs(text: string): number {
  return Math.min(6000, 1500 + text.length * 40);
}

