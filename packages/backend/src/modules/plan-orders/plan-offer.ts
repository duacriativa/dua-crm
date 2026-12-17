import * as crypto from 'crypto';

/**
 * Link de oferta do plano: preço e validade vão dentro de um token assinado (HMAC), sem tabela no banco.
 * Quem altera o preço no link quebra a assinatura e o link deixa de valer.
 */
export interface PlanOffer {
  price: number;
  expiresAt: Date;
}

/** Depois de vencer, quem já estava no questionário ainda consegue gerar o Pix por este tempo. */
export const OFFER_GRACE_MS = 2 * 3600_000;

const secret = () => process.env.PLAN_OFFER_SECRET || process.env.JWT_ACCESS_SECRET || '';

const sign = (body: string) => crypto.createHmac('sha256', secret()).update(`plan-offer:${body}`).digest('base64url');

export function signOffer(offer: PlanOffer): string {
  if (!secret()) throw new Error('Sem segredo para assinar o link de oferta (PLAN_OFFER_SECRET ou JWT_ACCESS_SECRET).');
  const body = Buffer.from(JSON.stringify({ p: offer.price, e: offer.expiresAt.getTime() })).toString('base64url');
  return `${body}.${sign(body)}`;
}

/** Lê o token; devolve null se for inválido ou adulterado (vencido continua sendo devolvido). */
export function readOffer(token: string | undefined | null): PlanOffer | null {
  if (!token || !secret()) return null;
  const [body, sig] = String(token).split('.');
  if (!body || !sig) return null;
  const expected = sign(body);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const { p, e } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof p !== 'number' || !(p > 0) || typeof e !== 'number') return null;
    return { price: p, expiresAt: new Date(e) };
  } catch {
    return null;
  }
}

export const offerActive = (o: PlanOffer, now = Date.now(), graceMs = 0) => o.expiresAt.getTime() + graceMs > now;
