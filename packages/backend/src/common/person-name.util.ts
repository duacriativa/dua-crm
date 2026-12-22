/**
 * Nome da pessoa x nome da empresa (Daniel, 22/12/2026).
 *
 * Cadastro antigo mistura os dois no mesmo campo: a Aline chegou como
 * "GLAMFITX" e o template de reunião saiu "Oi, Glamfitx!"; a Mariana era
 * chamada de "Flora" no Financeiro. Saudação usa nome de pessoa confirmado.
 * Sem nome de pessoa, saudação neutra, nunca o nome da empresa como pessoa.
 */

/** Palavras que denunciam nome de empresa/marca, não de pessoa. */
const COMPANY_WORDS = new Set([
  'loja', 'store', 'shop', 'boutique', 'brand', 'marca', 'moda', 'modas', 'fitness', 'fitwear',
  'confeccoes', 'confeccao', 'atelie', 'oficial', 'roupas', 'acessorios', 'calcados', 'ltda',
  'eireli', 'comercio', 'industria', 'distribuidora', 'atacado', 'varejo', 'kids', 'baby',
]);

const normKey = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** "Aline (GLAMFITX)" → pessoa Aline, empresa GLAMFITX. Sem parênteses, pessoa é o texto todo. */
export function splitPersonCompany(name: string | null | undefined): { person: string; company: string | null } {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim();
  const m = clean.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (m) return { person: m[1].trim(), company: m[2].trim() || null };
  // "BRUNA @santapassion" / "Flora Minha @floraminha": o @ é da marca, sai da saudação.
  return { person: clean.replace(/\s*@[\w.]+.*$/, '').trim(), company: null };
}

/** O texto parece nome de empresa/marca, e não de pessoa? */
export function looksLikeCompanyName(name: string | null | undefined, companyName?: string | null): boolean {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return true;
  if (/^\+?[\d\s()-]+$/.test(clean) || clean.includes('@') || /\d/.test(clean)) return true;
  const key = normKey(clean);
  if (companyName && key && key === normKey(companyName)) return true;
  const words = clean.split(' ').filter(Boolean);
  if (words.some((w) => COMPANY_WORDS.has(normKey(w)))) return true;
  // Tudo em maiúsculas com mais de uma palavra parece marca ("MODA CRM PLUS", "FLORA MINHA" em caixa alta).
  if (words.length > 1 && words.every((w) => w.length > 1 && w === w.toUpperCase())) return true;
  // Palavra única longa em caixa alta é marca ("GLAMFITX"); nome curto em caixa alta é pessoa ("BRUNA").
  if (words.length === 1 && clean.length >= 7 && clean === clean.toUpperCase()) return true;
  return false;
}

/**
 * Primeiro nome da pessoa para saudação, ou null quando só há empresa/marca.
 * Aceita o formato manual "Mariana Elleri (Flora Minha)" e o campo de empresa separado.
 */
export function greetingFirstName(
  name: string | null | undefined,
  companyName?: string | null,
): string | null {
  const { person, company } = splitPersonCompany(name);
  if (!person || looksLikeCompanyName(person, companyName ?? company)) return null;
  const first = person.split(/\s+/)[0];
  if (!first || first.length < 2) return null;
  return first[0].toUpperCase() + first.slice(1).toLowerCase();
}

/** Parâmetro de template da Meta exige valor: sem nome de pessoa, saudação neutra. */
export const NEUTRAL_GREETING = 'pessoal';

export function templateGreetingName(
  name: string | null | undefined,
  companyName?: string | null,
): string {
  return greetingFirstName(name, companyName) ?? NEUTRAL_GREETING;
}
