/**
 * Régua de cobrança do Financeiro: regras puras (sem banco, sem Nest), testadas em
 * billing-rules.spec.ts (`npm run test:billing`).
 *
 * Decisões de Daniel (21/12/2026): só cliente ativo, vinculado ao Asaas e com telefone
 * válido; uma mensagem por cliente por dia juntando cobranças do mesmo vencimento;
 * aviso 3 dias antes, lembrete no vencimento ajustado, cobrança 2 dias úteis depois e
 * humano aos 5 dias úteis. Modo de aprovação: nada sai sem aprovação e envio manual.
 * Pagamento orientado só por Pix, assinatura *Financeiro*: na primeira linha.
 */
import { NEUTRAL_GREETING, templateGreetingName } from '../../common/person-name.util';

// ─── Datas (dia civil "YYYY-MM-DD", sem fuso) ────────────────────────────────
// Vencimento é um dia, não um instante: guardado à meia-noite UTC e devolvido como
// "YYYY-MM-DD". Quem lê não converte fuso, então o dia nunca volta um.

const DAY_MS = 24 * 60 * 60 * 1000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export function isYmd(s: unknown): s is string {
  if (typeof s !== 'string' || !YMD.test(s)) return false;
  const d = ymdToDate(s);
  return !Number.isNaN(d.getTime()) && dateToYmd(d) === s;
}

/** "YYYY-MM-DD" → meia-noite UTC daquele dia. */
export function ymdToDate(ymd: string): Date {
  return new Date(`${ymd.slice(0, 10)}T00:00:00.000Z`);
}

/** Data gravada (meia-noite ou meio-dia UTC, legado) → "YYYY-MM-DD" do vencimento. */
export function dateToYmd(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  if (typeof d === 'string') return YMD.test(d.slice(0, 10)) ? d.slice(0, 10) : null;
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

export function addDays(ymd: string, n: number): string {
  return new Date(ymdToDate(ymd).getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = domingo … 6 = sábado, do dia civil. */
export function weekday(ymd: string): number {
  return ymdToDate(ymd).getUTCDay();
}

/** "YYYY-MM-DD" de hoje em America/Fortaleza (UTC-3 fixo, sem horário de verão). */
export function todayFortaleza(now: Date = new Date()): string {
  return new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Instante das 9h em America/Fortaleza do dia dado (12h UTC). */
export function nineAmFortaleza(ymd: string): Date {
  return new Date(`${ymd}T12:00:00.000Z`);
}

export function monthOf(ymd: string): string {
  return ymd.slice(0, 7);
}

export function isMonth(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

/** Primeiro e último dia do mês "YYYY-MM" (último inclusive). */
/** Último dia do mês "YYYY-MM" (28/29 em fevereiro conforme o ano). */
export function lastDayOfMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Vencimento esperado do mês para o dia combinado do contrato.
 * Dia 30 em fevereiro cai no último dia (28, ou 29 em ano bissexto) e o mês
 * seguinte volta ao dia 30, sem arrastar o ajuste.
 */
export function dueDateForMonth(month: string, dueDay: number | null | undefined): string | null {
  if (!dueDay || !isMonth(month)) return null;
  const day = Math.min(Math.max(Math.trunc(dueDay), 1), 31);
  return `${month}-${String(Math.min(day, lastDayOfMonth(month))).padStart(2, '0')}`;
}

/** Soma meses a um dia civil, prendendo no último dia do mês destino. */
export function addMonthsYmd(ymd: string, months: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const month = `${ny}-${String(nm).padStart(2, '0')}`;
  return `${month}-${String(Math.min(d, lastDayOfMonth(month))).padStart(2, '0')}`;
}

export interface ContractScheduleInput {
  startsAt?: Date | string | null;
  termMonths?: number | null;
  autoRenew?: boolean | null;
  renewalAt?: Date | string | null;
  nextAdjustmentAt?: Date | string | null;
  adjustmentIndex?: string | null;
  adjustmentFloorPercent?: number | null;
  lastAdjustmentAt?: Date | string | null;
  listValue?: number | null;
  monthlyValue: number;
}

/**
 * Renovação e reajuste do contrato. Data só existe se foi gravada: contrato
 * antigo sem início conhecido fica "sem data" para completar na tela, nunca
 * com data inventada. Estimativa usa só o piso percentual configurado, pois o
 * IPCA do período ainda não é conhecido. Nada aqui altera valor no Asaas.
 */
export function contractSchedule(c: ContractScheduleInput, today: string) {
  const renewalAt = dateToYmd(c.renewalAt ?? null);
  const nextAdjustmentAt = dateToYmd(c.nextAdjustmentAt ?? null);
  const daysTo = (ymd: string | null) =>
    ymd ? Math.round((ymdToDate(ymd).getTime() - ymdToDate(today).getTime()) / 86400000) : null;
  const alertLevel = (days: number | null) =>
    days === null || days < 0 ? null : days <= 7 ? 7 : days <= 30 ? 30 : days <= 60 ? 60 : null;
  const renewalDays = daysTo(renewalAt);
  const adjustmentDays = daysTo(nextAdjustmentAt);
  const floor = c.adjustmentFloorPercent ?? null;
  return {
    termMonths: c.termMonths ?? 6,
    autoRenew: c.autoRenew ?? true,
    renewalAt,
    nextAdjustmentAt,
    adjustmentIndex: c.adjustmentIndex ?? 'IPCA',
    adjustmentFloorPercent: floor,
    lastAdjustmentAt: dateToYmd(c.lastAdjustmentAt ?? null),
    listValue: c.listValue ?? null,
    currentValue: round2(c.monthlyValue),
    estimatedValue: floor !== null ? round2(c.monthlyValue * (1 + floor / 100)) : null,
    renewalDays,
    adjustmentDays,
    renewalAlert: alertLevel(renewalDays),
    adjustmentAlert: alertLevel(adjustmentDays),
    missingDates: !renewalAt || !nextAdjustmentAt,
  };
}

export function monthBounds(month: string): { start: string; end: string; nextStart: string } {
  const [y, m] = month.split('-').map(Number);
  const start = `${month}-01`;
  const nextStart = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { start, end: addDays(nextStart, -1), nextStart };
}

// ─── Feriados nacionais e dias úteis ─────────────────────────────────────────

/** Domingo de Páscoa (computus gregoriano anônimo). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const FIXED_HOLIDAYS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];

/** Feriado nacional: fixos + Sexta Santa + Corpus Christi. Carnaval é ponto facultativo, fica fora. */
export function isNationalHoliday(ymd: string): boolean {
  if (FIXED_HOLIDAYS.includes(ymd.slice(5))) return true;
  const easter = easterSunday(Number(ymd.slice(0, 4)));
  return ymd === addDays(easter, -2) || ymd === addDays(easter, 60);
}

/** Véspera de Natal e de Ano Novo: sem disparo da régua. */
export function isNoSendDay(ymd: string): boolean {
  return ymd.slice(5) === '12-24' || ymd.slice(5) === '12-31';
}

export function isBusinessDay(ymd: string): boolean {
  const wd = weekday(ymd);
  return wd >= 1 && wd <= 5 && !isNationalHoliday(ymd) && !isNoSendDay(ymd);
}

export function prevBusinessDay(ymd: string): string {
  let d = addDays(ymd, -1);
  while (!isBusinessDay(d)) d = addDays(d, -1);
  return d;
}

export function nextBusinessDay(ymd: string): string {
  let d = addDays(ymd, 1);
  while (!isBusinessDay(d)) d = addDays(d, 1);
  return d;
}

/** O próprio dia se for útil; senão o próximo dia útil. */
export function businessDayOnOrAfter(ymd: string): string {
  return isBusinessDay(ymd) ? ymd : nextBusinessDay(ymd);
}

/** O próprio dia se for útil; senão o dia útil anterior. */
export function businessDayOnOrBefore(ymd: string): string {
  return isBusinessDay(ymd) ? ymd : prevBusinessDay(ymd);
}

export function addBusinessDays(ymd: string, n: number): string {
  let d = ymd;
  for (let i = 0; i < n; i++) d = nextBusinessDay(d);
  return d;
}

// ─── Etapas da régua ─────────────────────────────────────────────────────────

export type BillingStage = 'BEFORE_3' | 'DUE' | 'AFTER_2BD' | 'HUMAN_5BD';
export const STAGE_ORDER: BillingStage[] = ['BEFORE_3', 'DUE', 'AFTER_2BD', 'HUMAN_5BD'];

export interface StagePlan {
  stage: BillingStage;
  /** Dia do disparo (9h America/Fortaleza), já ajustado para dia útil. */
  date: string;
  scheduledFor: Date;
  templateName: string | null; // null no HUMAN_5BD: nenhuma mensagem automática
}

export interface DueSchedule {
  dueDate: string;
  /** Vencimento ajustado: fim de semana/feriado empurra para o próximo dia útil;
   *  24/12 e 31/12 antecipam para o dia útil anterior (não cobra na véspera). */
  adjustedDue: string;
  stages: StagePlan[];
}

export function scheduleForDueDate(dueDate: string): DueSchedule {
  const adjustedDue = isBusinessDay(dueDate)
    ? dueDate
    : isNoSendDay(dueDate)
      ? prevBusinessDay(dueDate)
      : nextBusinessDay(dueDate);

  // Aviso leve: 3 dias corridos antes, antecipando para o último dia útil anterior.
  const before3 = businessDayOnOrBefore(addDays(dueDate, -3));
  const after2 = addBusinessDays(adjustedDue, 2);
  const human5 = addBusinessDays(adjustedDue, 5);

  // Template do vencimento: ajustado para depois (fim de semana/feriado) usa o texto
  // "venceu em…"; antecipado (24/31) ainda não venceu, então usa o aviso leve.
  const dueTemplate =
    adjustedDue > dueDate
      ? 'financeiro_vencimento_fim_semana'
      : adjustedDue < dueDate
        ? 'financeiro_lembrete_antes'
        : 'financeiro_vencimento';

  const plan = (stage: BillingStage, date: string, templateName: string | null): StagePlan => ({
    stage,
    date,
    scheduledFor: nineAmFortaleza(date),
    templateName,
  });

  return {
    dueDate,
    adjustedDue,
    stages: [
      plan('BEFORE_3', before3, 'financeiro_lembrete_antes'),
      plan('DUE', adjustedDue, dueTemplate),
      plan('AFTER_2BD', after2, 'financeiro_atraso_2_dias'),
      plan('HUMAN_5BD', human5, null),
    ],
  };
}

/** Etapa vigente no dia: a última cujo disparo já chegou (null se nenhuma). */
export function currentStage(schedule: DueSchedule, today: string): StagePlan | null {
  let current: StagePlan | null = null;
  for (const s of schedule.stages) if (s.date <= today) current = s;
  return current;
}

/** Próxima etapa ainda por vir depois do dia (null se a régua acabou). */
export function nextStage(schedule: DueSchedule, today: string): StagePlan | null {
  return schedule.stages.find((s) => s.date > today) ?? null;
}

// ─── Templates (código; submissão à Meta é manual, fora daqui) ───────────────

export interface BillingTemplateDef {
  name: string;
  stage: string;
  category: 'UTILITY';
  language: 'pt_BR';
  body: string;
  variables: ['nome', 'valor', 'data', 'link'];
}

const VARIABLES: ['nome', 'valor', 'data', 'link'] = ['nome', 'valor', 'data', 'link'];

export const BILLING_TEMPLATES: BillingTemplateDef[] = [
  {
    name: 'financeiro_lembrete_antes',
    stage: 'BEFORE_3',
    category: 'UTILITY',
    language: 'pt_BR',
    body: '*Financeiro*:\nOi, {{1}}, tudo bem? Passando para lembrar que a mensalidade da Dua de {{2}} vence em {{3}}. Deixei o link aqui para facilitar o pagamento por Pix: {{4}}. Qualquer dúvida, me chama por aqui.',
    variables: VARIABLES,
  },
  {
    name: 'financeiro_vencimento',
    stage: 'DUE',
    category: 'UTILITY',
    language: 'pt_BR',
    body: '*Financeiro*:\nOi, {{1}}, tudo bem? Passando para lembrar que a mensalidade da Dua de {{2}} vence hoje, {{3}}. Segue o link para pagamento por Pix: {{4}}. Se já pagou, pode desconsiderar. Se precisar ajustar a data, me fala por aqui.',
    variables: VARIABLES,
  },
  {
    name: 'financeiro_vencimento_fim_semana',
    stage: 'DUE_WEEKEND',
    category: 'UTILITY',
    language: 'pt_BR',
    body: '*Financeiro*:\nOi, {{1}}, tudo bem? A mensalidade da Dua de {{2}} venceu em {{3}}, que caiu em fim de semana ou feriado. Deixei o link aqui para facilitar o pagamento por Pix hoje: {{4}}. Se já pagou, pode desconsiderar.',
    variables: VARIABLES,
  },
  {
    name: 'financeiro_atraso_2_dias',
    stage: 'AFTER_2BD',
    category: 'UTILITY',
    language: 'pt_BR',
    body: '*Financeiro*:\nOi, {{1}}, tudo bem? Vi que a mensalidade da Dua de {{2}}, com vencimento em {{3}}, ainda está em aberto. Segue o link para pagamento por Pix: {{4}}. Aconteceu algum problema ou prefere que a gente ajuste a data?',
    variables: VARIABLES,
  },
];

export function templateByName(name: string | null | undefined): BillingTemplateDef | null {
  return BILLING_TEMPLATES.find((t) => t.name === name) ?? null;
}

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** "2026-12-20" → "20/12/2026" */
export function formatDateBR(ymd: string): string {
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Saudação do aviso: primeiro nome da pessoa, nunca o nome da empresa.
 * Sem nome de pessoa confirmado vai saudação neutra ("Oi, pessoal, tudo bem?"),
 * em vez de chamar a Mariana de "Flora".
 */
export function firstName(name: string | null | undefined, companyName?: string | null): string {
  return templateGreetingName(name, companyName);
}

/**
 * Quem recebe a saudação: responsável da ficha (pessoa) primeiro, contato depois.
 * Empresa do contrato/ficha entra só como referência para não saudar pela marca.
 */
export function billingGreetingName(input: {
  profileName?: string | null;
  profileBrand?: string | null;
  contactName?: string | null;
  contactCompanyName?: string | null;
  clientName?: string | null;
}): string {
  const company = input.profileBrand ?? input.contactCompanyName ?? input.clientName ?? null;
  const fromProfile = input.profileName ? templateGreetingName(input.profileName, company) : null;
  if (fromProfile && fromProfile !== NEUTRAL_GREETING) return fromProfile;
  return templateGreetingName(input.contactName, company);
}

export interface NoticeVariables {
  nome: string;
  valor: string;
  data: string;
  link: string;
}

export function renderTemplate(body: string, vars: NoticeVariables): string {
  return body
    .replaceAll('{{1}}', vars.nome)
    .replaceAll('{{2}}', vars.valor)
    .replaceAll('{{3}}', vars.data)
    .replaceAll('{{4}}', vars.link);
}

// ─── Telefone, nomes e chaves de cliente ─────────────────────────────────────

/** Só dígitos, com DDI 55 quando vier número brasileiro sem ele (10 ou 11 dígitos). */
export function brDigits(phone: string | null | undefined): string {
  let digits = (phone || '').replace(/\D/g, '');
  if (digits.startsWith('0') && digits.length > 10) digits = digits.slice(1);
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) digits = '55' + digits;
  // Celular antigo/truncado sem o nono dígito: 55 + DDD + [6-9] + 7 dígitos.
  // Insere o 9 uma vez; fixo (começa 2-5) e celular já com 9 ficam intactos.
  if (/^55[1-9]\d[6-9]\d{7}$/.test(digits)) digits = `${digits.slice(0, 4)}9${digits.slice(4)}`;
  return digits;
}

/** Primeiro telefone válido entre fontes; fonte truncada não esconde cadastro válido. */
export function firstValidBrPhone(phones: (string | null | undefined)[]): string | null {
  for (const phone of phones) {
    const normalized = normalizeBrPhone(phone);
    if (normalized) return normalized;
  }
  return null;
}

/** Telefone brasileiro discável no WhatsApp: 55 + DDD válido + celular (9) ou fixo (8). */
export function isValidBrPhone(phone: string | null | undefined): boolean {
  const digits = brDigits(phone);
  if (!/^55[1-9]\d(9\d{8}|[2-5]\d{7})$/.test(digits)) return false;
  if (/^(\d)\1+$/.test(digits.slice(4))) return false; // 999999999 e afins
  return true;
}

/** Formato guardado/exibido: "+5585989011558" ou null. */
export function normalizeBrPhone(phone: string | null | undefined): string | null {
  return isValidBrPhone(phone) ? `+${brDigits(phone)}` : null;
}

/** Nome "comparável": sem acento, caixa, pontuação e sufixos de empresa. */
export function normalizeName(s: string) {
  return (s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(ltda|me|eireli|mei|epp|sa|comercio|confeccoes|store|shop|moda|modas)\b/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ContractLike {
  id: string;
  clientName: string;
  status: string;
  contactId?: string | null;
  asaasCustomerId?: string | null;
  clientPhone?: string | null;
  billingPaused?: boolean | null;
  inactiveAt?: Date | string | null;
  cancelledAt?: Date | string | null;
}

/** Identidade do cliente na fila: cliente do Asaas, senão contato, senão nome normalizado. */
export function clientKeyOf(c: Pick<ContractLike, 'asaasCustomerId' | 'contactId' | 'clientName'>): string {
  if (c.asaasCustomerId) return `asaas:${c.asaasCustomerId}`;
  if (c.contactId) return `contact:${c.contactId}`;
  return `name:${normalizeName(c.clientName)}`;
}

export function isContractActive(c: Pick<ContractLike, 'status'>): boolean {
  return c.status === 'ACTIVE';
}

/**
 * Contrato conta no mês? Mês corrente/futuro: só ACTIVE (inativo sai do contratado e
 * do pendente na hora). Mês passado: conta se estava ativo em algum momento dele
 * (inativação/cancelamento dentro do mês ou depois), para o histórico não sumir.
 */
export function contractCountsInMonth(
  c: Pick<ContractLike, 'status' | 'inactiveAt' | 'cancelledAt'>,
  month: string,
  currentMonth: string,
): boolean {
  if (c.status === 'ACTIVE') return true;
  if (month >= currentMonth) return false;
  const { start } = monthBounds(month);
  const ended = dateToYmd(c.inactiveAt ?? c.cancelledAt ?? null);
  return !!ended && ended >= start;
}

// ─── Elegibilidade e agrupamento da régua ────────────────────────────────────

export interface EntryLike {
  id: string;
  contractId?: string | null;
  asaasPaymentId?: string | null;
  invoiceUrl?: string | null;
  value: number;
  status: string;
  dueDate: Date | string;
}

export function isOpenEntry(e: Pick<EntryLike, 'status'>): boolean {
  return e.status === 'PENDING' || e.status === 'OVERDUE';
}

/**
 * Cancelamento de lançamento velho: só lançamento manual ainda pendente/vencido.
 * Cobrança vinculada ao Asaas não é cancelada no CRM, para não divergir do Asaas:
 * a orientação é remover a cobrança no Asaas sem notificar o cliente.
 */
export function manualEntryCancellationBlock(
  e: Pick<EntryLike, 'status' | 'asaasPaymentId'>,
): string | null {
  if (e.asaasPaymentId) {
    return 'Cobrança vinculada ao Asaas não pode ser cancelada no CRM. Remova a cobrança no Asaas, sem notificar o cliente, e sincronize a fila.';
  }
  if (e.status === 'PAID') return 'Lançamento já recebido não pode ser cancelado como lançamento velho.';
  if (e.status === 'CANCELLED') return 'Lançamento já está cancelado.';
  if (!isOpenEntry(e)) return 'Só lançamento manual pendente ou vencido pode ser cancelado.';
  return null;
}

/** Histórico do cancelamento gravado na descrição, sem apagar o lançamento. */
export function cancelledEntryDescription(
  description: string | null | undefined,
  reason: string,
  cancelledOn: string,
): string {
  const base = (description || 'Mensalidade').trim();
  const note = `[Cancelado em ${formatDateBR(cancelledOn)}: ${reason.trim()}]`;
  return base.includes(note) ? base : `${base} ${note}`;
}

/**
 * Contrato entra na régua? Só ativo, vinculado ao Asaas, sem pausa e com telefone
 * válido. Telefone vem do contato quando há, senão do cadastro do contrato.
 */
export function contractEligibleForBilling(
  c: ContractLike,
  contactPhone?: string | null,
): { ok: boolean; reason: string | null; phone: string | null } {
  const phone = firstValidBrPhone([contactPhone, c.clientPhone]);
  if (!isContractActive(c)) return { ok: false, reason: 'inactive', phone };
  if (c.billingPaused) return { ok: false, reason: 'paused', phone };
  if (!c.asaasCustomerId) return { ok: false, reason: 'unlinked', phone };
  if (!phone) return { ok: false, reason: 'no_phone', phone };
  return { ok: true, reason: null, phone };
}

export interface NoticeGroup<E extends EntryLike = EntryLike> {
  clientKey: string;
  dueDate: string;
  entries: E[];
  contractIds: string[];
  amount: number;
  /** Links de fatura únicos, na ordem das cobranças. */
  invoiceUrls: string[];
}

/**
 * Junta cobranças abertas do mesmo cliente e mesmo vencimento numa mensagem só.
 * Cobrança sem link de fatura fica fora (template precisa do link); quem chama
 * decide o que fazer com ela (fila mostra em "sem vínculo ou sem telefone").
 */
export function groupEntriesForNotices<E extends EntryLike>(
  items: { entry: E; clientKey: string }[],
): NoticeGroup<E>[] {
  const groups = new Map<string, NoticeGroup<E>>();
  for (const { entry, clientKey } of items) {
    if (!isOpenEntry(entry) || !entry.invoiceUrl) continue;
    const dueDate = dateToYmd(entry.dueDate);
    if (!dueDate) continue;
    const key = `${clientKey}|${dueDate}`;
    let group = groups.get(key);
    if (!group) {
      group = { clientKey, dueDate, entries: [], contractIds: [], amount: 0, invoiceUrls: [] };
      groups.set(key, group);
    }
    group.entries.push(entry);
    if (entry.contractId && !group.contractIds.includes(entry.contractId)) group.contractIds.push(entry.contractId);
    group.amount += entry.value;
    if (!group.invoiceUrls.includes(entry.invoiceUrl)) group.invoiceUrls.push(entry.invoiceUrl);
  }
  return [...groups.values()].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.clientKey.localeCompare(b.clientKey));
}

/** Variável {{4}}: um link, ou vários separados por " e " (variável não aceita quebra de linha). */
export function linkVariable(invoiceUrls: string[]): string {
  return invoiceUrls.join(' e ');
}

export function noticeDedupeKey(clientKey: string, dueDate: string, stage: BillingStage): string {
  return `${clientKey}|${dueDate}|${stage}`;
}

/** Forma de pagamento guardada no lançamento, a partir do retorno do Asaas. */
export function paymentMethodOf(p: { status?: string | null; billingType?: string | null }): string | null {
  if (p.status === 'RECEIVED_IN_CASH') return 'CASH';
  const type = (p.billingType || '').toUpperCase();
  if (!type || type === 'UNDEFINED') return null;
  return type; // PIX | BOLETO | CREDIT_CARD | DEBIT_CARD | TRANSFER | DEPOSIT
}

/** Balde do cartão "recebido": Pix, dinheiro ou outro. */
export function receivedBucket(paymentMethod: string | null | undefined): 'pix' | 'cash' | 'other' {
  if (paymentMethod === 'PIX') return 'pix';
  if (paymentMethod === 'CASH') return 'cash';
  return 'other';
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

// ─── Página do cliente/contato ───────────────────────────────────────────────

export type ClientLifecycle = 'LEAD' | 'ACTIVE_CLIENT' | 'INACTIVE_CLIENT';

/**
 * Contrato ativo vinculado ao contato: cliente ativo. Só contrato
 * inativo/finalizado/cancelado: cliente inativo, mesmo se a ficha duplicada
 * ainda estiver ativa. Sem contrato, a ficha decide: ativa é cliente ativo sem
 * contrato; inativa é cliente inativo. Sem contrato e sem ficha: lead.
 */
export function classifyLifecycle(
  contracts: Pick<ContractLike, 'status'>[],
  profileClientStatus?: string | null,
): ClientLifecycle {
  if (contracts.some(isContractActive)) return 'ACTIVE_CLIENT';
  if (contracts.length) return 'INACTIVE_CLIENT';
  if (profileClientStatus === 'ACTIVE') return 'ACTIVE_CLIENT';
  if (profileClientStatus === 'INACTIVE') return 'INACTIVE_CLIENT';
  return 'LEAD';
}

/**
 * Contrato sem contato vinculado pertence a este contato? Só com telefone válido
 * igual (normalizado) ou e-mail igual. Contrato já vinculado a outro contato nunca
 * é puxado por semelhança, para não misturar clientes.
 */
export function contractMatchesContact(
  contract: { contactId?: string | null; clientPhone?: string | null; clientEmail?: string | null },
  contact: { id: string; phone?: string | null; email?: string | null },
): boolean {
  if (contract.contactId) return contract.contactId === contact.id;
  const contractPhone = normalizeBrPhone(contract.clientPhone);
  const contactPhone = normalizeBrPhone(contact.phone);
  if (contractPhone && contactPhone && contractPhone === contactPhone) return true;
  const contractEmail = (contract.clientEmail || '').trim().toLowerCase();
  const contactEmail = (contact.email || '').trim().toLowerCase();
  return !!contractEmail && contractEmail === contactEmail;
}
