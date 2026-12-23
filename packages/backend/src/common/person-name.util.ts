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
  // Caso 23/12/2026: "MODA CRM PLUS feminina" virou "Oi, Moda!" no lembrete da IA.
  'crm', 'plus', 'feminina', 'feminino', 'masculina', 'masculino', 'jeans', 'beauty', 'beleza',
  'cosmeticos', 'perfumaria', 'joias', 'semijoias', 'lingerie', 'praia', 'beach', 'academia',
  'suplementos', 'representacoes', 'consultoria', 'marketing', 'digital', 'outlet', 'atacadista',
  'varejista', 'textil', 'malharia', 'bolsas', 'infantil', 'juvenil', 'unissex', 'collection',
  'colecao', 'concept', 'studio', 'estudio', 'salao', 'clinica', 'escola', 'cursos', 'treinamento',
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
  // Sigla sem vogal no meio do nome é marca ("MODA CRM PLUS"), não pessoa.
  if (words.length > 1 && words.some((w) => w.length >= 2 && w === w.toUpperCase() && !/[AEIOUÁÉÍÓÚÂÊÔÃÕ]/.test(w))) return true;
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

/**
 * Bloco de perfil para o prompt da IA, o mesmo na resposta e no lembrete.
 * O lembrete não recebia esse bloco e copiava o "Oi, Moda!" da conversa (23/12/2026).
 */
export function personNameProfile(
  name: string | null | undefined,
  companyName?: string | null,
  personNameOverride?: string | null,
): string {
  const greeting = personNameOverride ?? greetingFirstName(name, companyName);
  const company = companyName ?? (looksLikeCompanyName(name) ? String(name).trim() : null);
  return greeting
    ? `\nNome da pessoa: ${greeting}${company ? `, da empresa ${company}` : ''} (use o primeiro nome dela com naturalidade; nunca chame a pessoa pelo nome da empresa).`
    : `\nNome da pessoa ainda não confirmado${company ? `; o cadastro só tem o nome da empresa, ${company}` : ''}. Não cumprimente pelo nome da empresa: saudação neutra e, no primeiro contato, pergunte de leve como pode chamar a pessoa. Mesmo que mensagens anteriores da conversa tenham chamado a pessoa pelo nome da empresa, não repita esse erro.`;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Trava determinística na saída da IA: sem nome de pessoa confirmado, tira o
 * vocativo com nome da empresa ("Oi, Moda!" vira "Oi!", "Tudo bem, Moda!" vira
 * "Tudo bem!"), mesmo se o modelo copiar a saudação errada do histórico.
 */
export function stripCompanyGreeting(
  text: string,
  name: string | null | undefined,
  companyName?: string | null,
): string {
  if (!text || greetingFirstName(name, companyName)) return text;
  const phrases = [companyName, name, splitPersonCompany(name).company]
    .map((s) => String(s ?? '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const tokens = new Set<string>();
  for (const phrase of phrases) {
    tokens.add(phrase);
    for (const word of phrase.split(' ')) if (word.length >= 3) tokens.add(word);
  }
  let out = text;
  // Frases inteiras primeiro, depois palavra a palavra ("MODA CRM PLUS" antes de "MODA").
  for (const token of [...tokens].sort((a, b) => b.length - a.length)) {
    const t = escapeRegExp(token);
    out = out
      // Saudação com vocativo: "Oi, Moda!" / "Tudo bem, Moda!" / "Bom dia, Moda,"
      .replace(new RegExp(`\\b(Oi|Olá|Ola|Ei|Bom dia|Boa tarde|Boa noite|Tudo bem|E aí),?\\s+${t}\\s*([!,.?])`, 'gi'), '$1$2')
      // Vocativo no começo da frase: "Moda, ainda tá por aí?"
      .replace(new RegExp(`(^|[.!?]\\s+)${t},\\s+(\\S)`, 'gi'), (_m, pre, next) => `${pre}${String(next).toUpperCase()}`)
      // Vocativo no meio: "sem pressa, Moda, é só chamar" / "sem pressa, Moda!"
      .replace(new RegExp(`,\\s+${t}\\s*([!,.?])`, 'gi'), '$1');
  }
  return out.replace(/\s{2,}/g, ' ').replace(/\s+([!,.?])/g, '$1').trim();
}
