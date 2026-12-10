import type { PrismaService } from '../../prisma/prisma.service';
import { callAgent, recordUsage } from './agent-llm';

/** Perguntas que a IA não soube responder aparecem por este tempo. */
export const GAP_DAYS = 30;

/**
 * Guarda a pergunta que a IA não soube responder, já resumida, para a equipe ensinar a resposta.
 * Nunca derruba a conversa: se o resumo falhar, guarda a última mensagem do cliente.
 */
export async function recordGap(
  prisma: PrismaService,
  tenantId: string,
  transcript: string,
  opts: { conversationId?: string | null; contactName?: string | null; lastClientMessage: string },
) {
  let question = opts.lastClientMessage.trim();
  try {
    const { text, usage } = await callAgent({
      model: 'claude-haiku-5-5',
      system: 'Você ajuda a equipe da Dua Criativa a ensinar a assistente virtual. Escreva em português, sem markdown.',
      prompt: `Conversa:\n${transcript}\n\nA assistente não soube responder a última pergunta do cliente. Escreva em até 3 frases qual é a pergunta, com o contexto que a equipe precisa para responder (produto, serviço, situação). Comece com "Cliente" e o nome, se souber.`,
      timeoutMs: 20_000,
    });
    await recordUsage(prisma, tenantId, 'reply', usage);
    if (text.trim()) question = text.trim();
  } catch { /* fica a última mensagem */ }
  if (!question) return null;
  return prisma.aiGap.create({
    data: {
      tenantId,
      conversationId: opts.conversationId ?? null,
      contactName: opts.contactName?.slice(0, 120) ?? null,
      question: question.slice(0, 1500),
    },
  }).catch(() => null);
}
