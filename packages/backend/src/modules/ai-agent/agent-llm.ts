import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';

export const AGENT_MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5'] as const;
export type AgentModel = (typeof AGENT_MODELS)[number];

/** US$ por milhão de tokens (tabela da Anthropic, nov/2026). Escrita no cache = 1,25x a entrada; leitura = 0,1x. */
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-haiku-5-5': { input: 0.10, output: 0.50, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.10, cacheWrite: 2.5 },
};

export interface AgentUsage {
  model: string;
  inputTokens: number;      // lidos sem cache
  cacheReadTokens: number;  // lidos do cache (5% do preço no Sonnet)
  cacheWriteTokens: number; // gravados no cache
  outputTokens: number;     // escritos, incluindo o que ela pensou
  costUsd: number;
}

export function usageCost(model: string, u: Omit<AgentUsage, 'model' | 'costUsd'>): number {
  const p = PRICES[model] ?? PRICES['claude-sonnet-5-5'];
  return (u.inputTokens * p.input + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite + u.outputTokens * p.output) / 1_000_000;
}

/**
 * Uma resposta do agente. O prompt de sistema (roteiro + base) fica em cache: as próximas
 * respostas, nos 5 minutos seguintes, pagam só 10% pela leitura dele. Esforço baixo: conversa
 * de WhatsApp não precisa de raciocínio longo.
 */
export async function callAgent(opts: { model: AgentModel; system: string; prompt: string; timeoutMs?: number }): Promise<{ text: string; usage: AgentUsage }> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new BadRequestException('IA não configurada: defina ANTHROPIC_API_KEY no servidor.');
  const sonnet = opts.model === 'claude-sonnet-5-5';
  const base = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '');
  const headers: Record<string, string> = { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
  const body: any = {
    model: opts.model,
    max_tokens: 2000,
    output_config: { effort: 'low' },
    system: [{ type: 'text', text: opts.system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: opts.prompt }],
  };
  if (sonnet) {
    // Se o Sonnet recusar por engano (filtro de segurança), a própria API refaz com outro modelo
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    body.fallbacks = 'default';
  }

  let res: Response;
  try {
    res = await fetch(`${base}/v1/messages`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000) });
  } catch (err: any) {
    throw new BadRequestException(`Erro ao conectar na IA: ${err.message}`);
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new BadRequestException(`Falha na IA (${res.status}): ${data?.error?.message ?? 'sem detalhe'}`);
  if (data.stop_reason === 'refusal') throw new BadRequestException('A IA recusou responder essa mensagem.');

  const text = (data.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('').trim();
  const u = data.usage ?? {};
  const counts = {
    inputTokens: u.input_tokens ?? 0,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
    outputTokens: u.output_tokens ?? 0,
  };
  const model = data.model ?? opts.model;
  return { text, usage: { model, ...counts, costUsd: usageCost(model, counts) } };
}

/** Guarda o gasto (para saber o custo real por cliente). Nunca derruba a resposta. */
export async function recordUsage(prisma: PrismaService, tenantId: string, feature: 'test' | 'suggest' | 'reply', usage: AgentUsage) {
  await prisma.aiUsage.create({ data: { tenantId, feature, ...usage } }).catch(() => undefined);
}
