/**
 * Montagem da fila do Financeiro a partir de linhas já lidas do banco (puro, testado
 * em billing-rules.spec.ts). O serviço só busca contratos, lançamentos e avisos e
 * entrega aqui; cards, seções, urgência e próxima ação nascem neste arquivo.
 */
import {
  BILLING_TEMPLATES,
  addDays,
  clientKeyOf,
  contractCountsInMonth,
  contractSchedule,
  contractEligibleForBilling,
  currentStage,
  dateToYmd,
  dueDateForMonth,
  formatBRL,
  firstValidBrPhone,
  formatDateBR,
  groupEntriesForNotices,
  isContractActive,
  isOpenEntry,
  monthBounds,
  nextStage,
  nineAmFortaleza,
  normalizeBrPhone,
  normalizeName,
  receivedBucket,
  round2,
  scheduleForDueDate,
} from './billing-rules';

export const SERVICE_LABELS: Record<string, string> = {
  SOCIAL_MEDIA: 'G. Redes',
  PAID_TRAFFIC: 'G. Anúncios',
  CRM_SETUP: 'CRM',
  CONSULTING: 'Consultoria',
  OTHER: 'Outro',
};

export interface QueueContract {
  id: string;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  contactId: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  asaasCustomerId: string | null;
  serviceType: string;
  monthlyValue: number;
  status: string;
  startsAt: Date | string;
  endsAt: Date | string | null;
  billingPaused: boolean;
  billingPauseReason: string | null;
  inactiveAt: Date | string | null;
  inactiveReason: string | null;
  cancelledAt: Date | string | null;
  cancellationReason: string | null;
  dueDay?: number | null;
  termMonths?: number | null;
  autoRenew?: boolean | null;
  renewalAt?: Date | string | null;
  nextAdjustmentAt?: Date | string | null;
  adjustmentIndex?: string | null;
  adjustmentFloorPercent?: number | null;
  lastAdjustmentAt?: Date | string | null;
  listValue?: number | null;
}

export interface QueueEntry {
  id: string;
  contractId: string | null;
  asaasPaymentId: string | null;
  asaasCustomerId: string | null;
  invoiceUrl: string | null;
  billingType: string | null;
  paymentMethod: string | null;
  description: string | null;
  value: number;
  status: string;
  dueDate: Date | string;
  paidAt: Date | string | null;
  clientName: string;
}

export interface QueueNotice {
  id: string;
  clientKey: string;
  stage: string;
  status: string;
  scheduledFor: Date | string;
  dueDate: Date | string;
  amount: number;
  entryIds: string[];
  contractIds: string[];
  templateName: string | null;
  messagePreview: string;
  recipientName: string | null;
  phone: string | null;
  approvedAt: Date | string | null;
  sentAt: Date | string | null;
  repliedAt: Date | string | null;
  pausedReason: string | null;
  conversationId: string | null;
  lastError: string | null;
  createdAt: Date | string;
}

/** Ficha do cliente (ClientProfile): status do cliente mesmo sem contrato no Financeiro. */
export interface QueueProfile {
  id: string;
  contactId: string | null;
  clientStatus: string; // ACTIVE | INACTIVE
  name: string;
  brand: string | null;
  legalName: string | null;
  email: string | null;
  phone: string | null;
}

/** Contato do CRM para localizar cadastro e mostrar cliente sem contrato. */
export interface QueueContactRef {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  type: string; // LEAD | CLIENT
}

export interface QueueInconsistency {
  kind: string;
  label: string;
  detail: string;
}

const iso = (d: Date | string | null | undefined): string | null =>
  !d ? null : d instanceof Date ? d.toISOString() : new Date(d).toISOString();

export function serializeNotice(n: QueueNotice) {
  return {
    id: n.id,
    stage: n.stage,
    status: n.status,
    scheduledFor: iso(n.scheduledFor),
    dueDate: dateToYmd(n.dueDate),
    amount: round2(n.amount),
    entryIds: n.entryIds,
    templateName: n.templateName,
    messagePreview: n.messagePreview,
    recipientName: n.recipientName,
    phone: n.phone,
    approvedAt: iso(n.approvedAt),
    sentAt: iso(n.sentAt),
    repliedAt: iso(n.repliedAt),
    pausedReason: n.pausedReason,
    conversationId: n.conversationId,
    lastError: n.lastError,
  };
}

export function serializeEntry(e: QueueEntry, divergent = false) {
  return {
    id: e.id,
    contractId: e.contractId,
    asaasPaymentId: e.asaasPaymentId,
    asaasCustomerId: e.asaasCustomerId,
    invoiceUrl: e.invoiceUrl,
    billingType: e.billingType,
    paymentMethod: e.paymentMethod,
    description: e.description,
    value: round2(e.value),
    status: e.status,
    dueDate: dateToYmd(e.dueDate),
    paidAt: dateToYmd(e.paidAt),
    source: e.asaasPaymentId ? 'asaas' : 'manual',
    divergent,
  };
}

/**
 * Reconciliação CRM x Asaas: cobrança sincronizada do Asaas manda. Lançamento
 * manual aberto é divergente quando já existe cobrança Asaas do mesmo
 * cliente/contrato no mesmo mês (duplicado ou substituído, inclusive já pago)
 * ou quando venceu sem confirmação no Asaas. Ele fica no histórico e nas
 * inconsistências, fora de aberto, ação de hoje e régua, até humano cancelar
 * ou confirmar. Manual futuro sem duplicidade segue válido.
 */
export function divergentManualEntryIds(
  entries: QueueEntry[],
  contracts: QueueContract[],
  today: string,
): Set<string> {
  const contractById = new Map(contracts.map((c) => [c.id, c]));
  const asaasEntries = entries.filter((e) => e.asaasPaymentId && e.status !== 'CANCELLED');
  const relatedAsaas = (manual: QueueEntry) => {
    const contract = manual.contractId ? contractById.get(manual.contractId) : undefined;
    const customerId = manual.asaasCustomerId ?? contract?.asaasCustomerId ?? null;
    const month = (dateToYmd(manual.dueDate) ?? '').slice(0, 7);
    return asaasEntries.filter((e) => {
      if ((dateToYmd(e.dueDate) ?? '').slice(0, 7) !== month) return false;
      const entryContract = e.contractId ? contractById.get(e.contractId) : undefined;
      return (
        (!!manual.contractId && e.contractId === manual.contractId) ||
        (!!customerId && (e.asaasCustomerId === customerId || entryContract?.asaasCustomerId === customerId)) ||
        normalizeName(e.clientName) === normalizeName(manual.clientName)
      );
    });
  };
  const divergent = new Set<string>();
  for (const e of entries) {
    if (e.asaasPaymentId || e.status === 'CANCELLED') continue;
    const due = dateToYmd(e.dueDate) ?? '';
    const related = relatedAsaas(e);
    // Manual pago duplicando cobrança Asaas do mesmo mês/valor não entra no recebido.
    const paidDuplicate =
      e.status === 'PAID' && related.some((a) => Math.abs(a.value - e.value) < 0.01);
    if (paidDuplicate || (isOpenEntry(e) && (related.length || due < today))) divergent.add(e.id);
  }
  return divergent;
}

/**
 * Totais do mês na mesma definição dos cards da fila: recebido é lançamento PAID
 * com vencimento no mês (Asaas sincronizado + manual/dinheiro), sem duplicar a
 * mesma cobrança Asaas e sem manual divergente que repete cobrança do Asaas.
 * Pendente/vencido são abertos não divergentes com vencimento até o fim do mês.
 */
export function monthFinancialTotals(
  entries: QueueEntry[],
  contracts: Pick<
    QueueContract,
    'id' | 'clientName' | 'asaasCustomerId' | 'status' | 'startsAt' | 'inactiveAt' | 'cancelledAt'
  >[],
  month: string,
  today: string,
) {
  const { start: monthStart, end: monthEnd } = monthBounds(month);
  const byKey = new Map<string, QueueEntry>();
  for (const e of entries) {
    const key = e.asaasPaymentId ? `asaas:${e.asaasPaymentId}` : `id:${e.id}`;
    const prev = byKey.get(key);
    const score = (x: QueueEntry) => (x.contractId ? 2 : 0) + (x.invoiceUrl ? 1 : 0);
    if (!prev || score(e) > score(prev)) byKey.set(key, e);
  }
  const deduped = [...byKey.values()];
  const divergent = divergentManualEntryIds(deduped, contracts as QueueContract[], today);
  const inMonth = (e: QueueEntry) => {
    const due = dateToYmd(e.dueDate) ?? '';
    return due >= monthStart && due <= monthEnd;
  };
  const receivedEntries = deduped.filter((e) => inMonth(e) && e.status === 'PAID' && !divergent.has(e.id));
  const contractById = new Map(contracts.map((c) => [c.id, c]));
  const currentMonth = today.slice(0, 7);
  const entryCounted = (e: QueueEntry) => {
    const c = e.contractId ? contractById.get(e.contractId) : undefined;
    return !c || ((dateToYmd(c.startsAt) ?? '9999-12-31') < monthBounds(month).nextStart &&
      contractCountsInMonth(c as QueueContract, month, currentMonth));
  };
  const openEntries = deduped.filter(
    (e) => isOpenEntry(e) && !divergent.has(e.id) && entryCounted(e) &&
      (dateToYmd(e.dueDate) ?? '9999') <= monthEnd,
  );
  const overdueEntries = openEntries.filter((e) => (dateToYmd(e.dueDate) ?? '') < today);
  const upcomingEntries = openEntries.filter((e) => (dateToYmd(e.dueDate) ?? '') >= today);
  const sum = (list: QueueEntry[]) => round2(list.reduce((s, e) => s + e.value, 0));
  return {
    received: sum(receivedEntries),
    receivedCount: receivedEntries.length,
    receivedPix: sum(receivedEntries.filter((e) => receivedBucket(e.paymentMethod) === 'pix')),
    receivedCash: sum(receivedEntries.filter((e) => receivedBucket(e.paymentMethod) === 'cash')),
    receivedOther: sum(receivedEntries.filter((e) => receivedBucket(e.paymentMethod) === 'other')),
    pending: sum(upcomingEntries),
    pendingCount: upcomingEntries.length,
    overdue: sum(overdueEntries),
    overdueCount: overdueEntries.length,
  };
}

interface Group {
  key: string;
  contracts: QueueContract[];
  entries: QueueEntry[];
  notices: QueueNotice[];
  profile: QueueProfile | null;
  contact: QueueContactRef | null;
}

export type QueueStatusFilter = 'active' | 'inactive' | 'all';

export function buildQueue(input: {
  month: string;
  today: string;
  now: Date;
  statusFilter: QueueStatusFilter;
  contracts: QueueContract[];
  entries: QueueEntry[];
  notices: QueueNotice[];
  profiles?: QueueProfile[];
  contacts?: QueueContactRef[];
}) {
  const { month, today, now, statusFilter } = input;
  const { start: monthStart, end: monthEnd, nextStart } = monthBounds(month);
  const prevMonth = monthBounds(addDays(monthStart, -1).slice(0, 7));
  const currentMonth = today.slice(0, 7);
  const weekEnd = addDays(today, 7);
  const profiles = input.profiles ?? [];
  const contacts = input.contacts ?? [];

  // Sync/órfãs podem repetir a mesma cobrança; contrato/cobrança contam uma vez.
  const contractsInput = [...new Map(input.contracts.map((c) => [c.id, c])).values()];
  const entryScore = (e: QueueEntry) => (e.contractId ? 2 : 0) + (e.invoiceUrl ? 1 : 0);
  const entriesByKey = new Map<string, QueueEntry>();
  for (const e of input.entries) {
    const key = e.asaasPaymentId ? `asaas:${e.asaasPaymentId}` : `id:${e.id}`;
    const prev = entriesByKey.get(key);
    if (!prev || entryScore(e) > entryScore(prev)) entriesByKey.set(key, e);
  }
  const entriesInput = [...entriesByKey.values()];
  const contractById = new Map(contractsInput.map((c) => [c.id, c]));
  const divergentIds = divergentManualEntryIds(entriesInput, contractsInput, today);
  const isDivergent = (e: QueueEntry) => divergentIds.has(e.id);
  const groups = new Map<string, Group>();
  const groupOf = (key: string): Group => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, contracts: [], entries: [], notices: [], profile: null, contact: null }));
    return g;
  };

  for (const c of contractsInput) groupOf(clientKeyOf(c)).contracts.push(c);
  for (const e of entriesInput) {
    const contract = e.contractId ? contractById.get(e.contractId) : undefined;
    // Cobrança Asaas órfã entra no grupo do cliente Asaas, sem duplicar o cliente
    // ao lado do contrato vinculado ao mesmo customer.
    const key = contract
      ? clientKeyOf(contract)
      : e.asaasCustomerId
        ? `asaas:${e.asaasCustomerId}`
        : `name:${normalizeName(e.clientName)}`;
    groupOf(key).entries.push(e);
  }
  for (const n of input.notices) {
    const g = groups.get(n.clientKey);
    if (g) g.notices.push(n);
  }

  // Índices para localizar cadastro (ficha/contato) de um contrato e para juntar
  // ficha/contato ao grupo certo sem duplicar cliente.
  const emailKey = (e: string | null | undefined) => (e || '').trim().toLowerCase() || null;
  const byContactId = new Map<string, Group>();
  const byPhone = new Map<string, Group>();
  const byEmail = new Map<string, Group>();
  const byName = new Map<string, Group>();
  const register = (
    g: Group,
    ids: (string | null | undefined)[],
    phones: (string | null | undefined)[],
    emails: (string | null | undefined)[],
    names: (string | null | undefined)[],
  ) => {
    for (const id of ids) if (id && !byContactId.has(id)) byContactId.set(id, g);
    for (const p of phones) {
      const normalized = normalizeBrPhone(p);
      if (normalized && !byPhone.has(normalized)) byPhone.set(normalized, g);
    }
    for (const e of emails) {
      const key = emailKey(e);
      if (key && !byEmail.has(key)) byEmail.set(key, g);
    }
    for (const n of names) {
      const key = n ? normalizeName(n) : '';
      if (key && !byName.has(key)) byName.set(key, g);
    }
  };
  const findGroup = (
    contactId: string | null | undefined,
    phone: string | null | undefined,
    email: string | null | undefined,
    names: (string | null | undefined)[],
  ): Group | undefined =>
    (contactId ? byContactId.get(contactId) : undefined) ??
    (normalizeBrPhone(phone) ? byPhone.get(normalizeBrPhone(phone)!) : undefined) ??
    (emailKey(email) ? byEmail.get(emailKey(email)!) : undefined) ??
    names.map((n) => (n ? byName.get(normalizeName(n)) : undefined)).find(Boolean);

  for (const g of groups.values()) {
    register(
      g,
      g.contracts.map((c) => c.contactId),
      g.contracts.flatMap((c) => [c.contactPhone, c.clientPhone]),
      g.contracts.flatMap((c) => [c.contactEmail, c.clientEmail]),
      [...g.contracts.flatMap((c) => [c.clientName, c.contactName]), ...g.entries.map((e) => e.clientName)],
    );
  }

  // Ficha do cliente: junta ao grupo do contrato ou vira grupo próprio (cliente
  // ativo/inativo sem contrato visível no Financeiro).
  for (const profile of profiles) {
    const found = findGroup(profile.contactId, profile.phone, profile.email, [profile.brand, profile.name, profile.legalName]);
    const g = found ?? groupOf(profile.contactId ? `contact:${profile.contactId}` : `profile:${profile.id}`);
    if (!g.profile) g.profile = profile;
    register(g, [profile.contactId], [profile.phone], [profile.email], [profile.brand, profile.name, profile.legalName]);
  }
  // Contato marcado como cliente sem contrato/ficha: grupo próprio. Contato lead só
  // encosta em grupo de cobrança órfã com o mesmo nome, para mostrar o telefone dele.
  for (const contact of contacts) {
    const found = findGroup(contact.id, contact.phone, contact.email, [contact.name]);
    if (found) {
      if (!found.contact && (!found.contracts.length || found.contracts.some((c) => c.contactId === contact.id))) {
        found.contact = contact;
      }
      continue;
    }
    if (contact.type === 'CLIENT') {
      const g = groupOf(`contact:${contact.id}`);
      g.contact = contact;
      register(g, [contact.id], [contact.phone], [contact.email], [contact.name]);
    }
  }

  // Cadastro localizado para um grupo de contratos? (ficha ou contato por
  // contactId, telefone/e-mail normalizados ou nome normalizado)
  const registeredPhones = new Set(
    [...profiles.map((p) => normalizeBrPhone(p.phone)), ...contacts.map((c) => normalizeBrPhone(c.phone))].filter(Boolean),
  );
  const registeredEmails = new Set(
    [...profiles.map((p) => emailKey(p.email)), ...contacts.map((c) => emailKey(c.email))].filter(Boolean),
  );
  const registeredNames = new Set(
    [
      ...profiles.flatMap((p) => [p.brand, p.name, p.legalName]),
      ...contacts.map((c) => c.name),
    ]
      .map((n) => (n ? normalizeName(n) : ''))
      .filter(Boolean),
  );

  // ── Cards ────────────────────────────────────────────────────────────────
  const counted = (c: QueueContract) =>
    (dateToYmd(c.startsAt) ?? '9999-12-31') < nextStart && contractCountsInMonth(c, month, currentMonth);
  const entryCounted = (e: QueueEntry) => {
    const c = e.contractId ? contractById.get(e.contractId) : undefined;
    return !c || counted(c); // lançamento sem contrato entra (não some do caixa)
  };
  const inMonth = (e: QueueEntry) => {
    const due = dateToYmd(e.dueDate) ?? '';
    return due >= monthStart && due <= monthEnd;
  };
  const openUntilMonthEnd = (e: QueueEntry) =>
    isOpenEntry(e) && !isDivergent(e) && (dateToYmd(e.dueDate) ?? '9999') <= monthEnd;

  const monthEntries = entriesInput.filter((e) => inMonth(e) && e.status !== 'CANCELLED' && entryCounted(e));
  // Receita do mês não some porque o cliente inativou: pago no mês conta no recebido
  // mesmo fora do contratado (aparece como encerrado no mês nas inconsistências).
  const receivedEntries = entriesInput.filter((e) => inMonth(e) && e.status === 'PAID' && !isDivergent(e));
  const openEntries = entriesInput.filter((e) => openUntilMonthEnd(e) && entryCounted(e));
  const inactiveContracts = contractsInput.filter((c) => !isContractActive(c));
  const inactiveOpen = entriesInput.filter((e) => {
    const c = e.contractId ? contractById.get(e.contractId) : undefined;
    return !!c && !isContractActive(c) && openUntilMonthEnd(e);
  });

  // Sem cobrança lançada: contrato ativo no mês sem lançamento no mês. Cobrança única
  // que cobre o cliente todo (valor ≈ soma dos contratos) cobre todos os contratos dele.
  const unlaunchedContractIds = new Set<string>();
  for (const g of groups.values()) {
    // Status ACTIVE manda: endsAt antigo com contrato ainda ativo não esconde o
    // lançamento faltando (ex.: dois contratos sem cobrança, card mostrava um só).
    const activeContracts = g.contracts.filter(
      (c) => isContractActive(c) && (dateToYmd(c.startsAt) ?? '9999') < nextStart,
    );
    if (!activeContracts.length) continue;
    const contracted = activeContracts.reduce((s, c) => s + c.monthlyValue, 0);
    // Cobrança única do cliente todo cobre todos só quando não está vinculada a um
    // contrato específico; cobrança vinculada cobre só o contrato dela.
    const groupBilled = g.entries
      .filter(
        (e) =>
          inMonth(e) &&
          e.status !== 'CANCELLED' &&
          e.asaasPaymentId &&
          (!e.contractId || !activeContracts.some((c) => c.id === e.contractId)),
      )
      .reduce((s, e) => s + e.value, 0);
    if (contracted > 0 && groupBilled >= 0.8 * contracted) continue;
    for (const c of activeContracts) {
      const hasEntry = g.entries.some(
        (e) => e.contractId === c.id && inMonth(e) && e.status !== 'CANCELLED' && !isDivergent(e),
      );
      if (!hasEntry) unlaunchedContractIds.add(c.id);
    }
  }

  const cards = {
    contracted: round2(contractsInput.filter(counted).reduce((s, c) => s + c.monthlyValue, 0)),
    billedAsaas: round2(monthEntries.filter((e) => e.asaasPaymentId).reduce((s, e) => s + e.value, 0)),
    received: round2(receivedEntries.reduce((s, e) => s + e.value, 0)),
    receivedPix: round2(receivedEntries.filter((e) => receivedBucket(e.paymentMethod) === 'pix').reduce((s, e) => s + e.value, 0)),
    receivedCash: round2(receivedEntries.filter((e) => receivedBucket(e.paymentMethod) === 'cash').reduce((s, e) => s + e.value, 0)),
    receivedOther: round2(receivedEntries.filter((e) => receivedBucket(e.paymentMethod) === 'other').reduce((s, e) => s + e.value, 0)),
    openOverdue: round2(openEntries.filter((e) => (dateToYmd(e.dueDate) ?? '') < today).reduce((s, e) => s + e.value, 0)),
    openUpcoming: round2(openEntries.filter((e) => (dateToYmd(e.dueDate) ?? '') >= today).reduce((s, e) => s + e.value, 0)),
    unlaunchedCount: unlaunchedContractIds.size,
    unlaunchedValue: round2(
      contractsInput.filter((c) => unlaunchedContractIds.has(c.id)).reduce((s, c) => s + c.monthlyValue, 0),
    ),
    inactiveOpenCount: inactiveOpen.length,
    inactiveOpenValue: round2(inactiveOpen.reduce((s, e) => s + e.value, 0)),
    // Clientes com pelo menos uma inconsistência (mesmo tamanho da seção)
    inconsistencyCount: 0,
  };

  // ── Grupos de cliente ────────────────────────────────────────────────────
  const sections = {
    actionToday: [] as string[],
    thisWeek: [] as string[],
    unlaunched: [] as string[],
    missing: [] as string[],
    inactiveExceptions: [] as string[],
    inactive: [] as string[],
    paid: [] as string[],
    inconsistencies: [] as string[],
  };

  const clients = [...groups.values()]
    .filter((g) => g.contracts.length || g.entries.length || g.profile || g.contact)
    .map((g) => {
      const activeContracts = g.contracts.filter(isContractActive);
      // Ativo pelo contrato; sem contrato, pela ficha do cliente ou pelo contato
      // marcado como cliente. Cobrança órfã sem cadastro não é cliente ativo.
      const active = g.contracts.length
        ? activeContracts.length > 0
        : g.profile
          ? g.profile.clientStatus === 'ACTIVE'
          : g.contact
            ? g.contact.type === 'CLIENT'
            : false;
      const relevant = activeContracts.length ? activeContracts : g.contracts;
      const billingPaused = relevant.length > 0 && relevant.every((c) => c.billingPaused);
      const billingPauseReason = relevant.find((c) => c.billingPaused)?.billingPauseReason ?? null;

      const withContact = g.contracts.find((c) => c.contactId);
      const phoneCandidates = [
        ...g.contracts.flatMap((c) => [c.contactPhone, c.clientPhone]),
        g.profile?.phone,
        g.contact?.phone,
      ];
      const phoneRaw = firstValidBrPhone(phoneCandidates) ?? phoneCandidates.find(Boolean) ?? null;
      const phone = normalizeBrPhone(phoneRaw) ?? phoneRaw;
      const contactName = withContact?.contactName ?? g.profile?.name ?? g.contact?.name ?? null;
      const email =
        withContact?.contactEmail ||
        g.contracts.find((c) => c.clientEmail)?.clientEmail ||
        g.profile?.email ||
        g.contact?.email ||
        null;
      const clientName =
        g.contracts[0]?.clientName ??
        g.profile?.brand ??
        g.profile?.name ??
        g.entries[0]?.clientName ??
        g.contact?.name ??
        '';

      const inactiveAts = g.contracts
        .map((c) => iso(c.inactiveAt ?? c.cancelledAt))
        .filter(Boolean)
        .sort() as string[];
      const inactiveAt = active ? null : (inactiveAts[inactiveAts.length - 1] ?? null);
      const inactiveReason = active
        ? null
        : (g.contracts.find((c) => c.inactiveReason)?.inactiveReason ??
          g.contracts.find((c) => c.cancellationReason)?.cancellationReason ??
          (g.profile?.clientStatus === 'INACTIVE' ? 'Ficha do cliente inativa' : null));

      const entries = [...g.entries]
        .sort((a, b) => (dateToYmd(a.dueDate) ?? '').localeCompare(dateToYmd(b.dueDate) ?? ''));
      const open = entries.filter(openUntilMonthEnd);
      const monthPaid = entries.filter((e) => inMonth(e) && e.status === 'PAID' && !isDivergent(e));
      const notices = [...g.notices].sort((a, b) => (iso(b.createdAt) ?? '').localeCompare(iso(a.createdAt) ?? ''));
      const lastNotice = notices[0] ?? null;

      const openMonth = open.filter(inMonth);
      const openOld = open.filter((e) => (dateToYmd(e.dueDate) ?? '') < monthStart);
      const totals = {
        contracted: round2(
          [...new Map(g.contracts.filter(counted).map((c) => [`${c.serviceType}|${c.monthlyValue}|${c.dueDay ?? ''}|${c.status}`, c])).values()]
            .reduce((s, c) => s + c.monthlyValue, 0),
        ),
        billed: round2(entries.filter((e) => inMonth(e) && e.asaasPaymentId && e.status !== 'CANCELLED').reduce((s, e) => s + e.value, 0)),
        received: round2(monthPaid.reduce((s, e) => s + e.value, 0)),
        open: round2(open.reduce((s, e) => s + e.value, 0)),
        overdue: round2(open.filter((e) => (dateToYmd(e.dueDate) ?? '') < today).reduce((s, e) => s + e.value, 0)),
        upcoming: round2(open.filter((e) => (dateToYmd(e.dueDate) ?? '') >= today).reduce((s, e) => s + e.value, 0)),
        // Mês x resíduo antigo separados: cabeçalho e ordenação usam o mês, o
        // vencido de meses anteriores aparece à parte, sem somar no vencimento atual.
        openMonth: round2(openMonth.reduce((s, e) => s + e.value, 0)),
        overdueMonth: round2(openMonth.filter((e) => (dateToYmd(e.dueDate) ?? '') < today).reduce((s, e) => s + e.value, 0)),
        upcomingMonth: round2(openMonth.filter((e) => (dateToYmd(e.dueDate) ?? '') >= today).reduce((s, e) => s + e.value, 0)),
        openOld: round2(openOld.reduce((s, e) => s + e.value, 0)),
        monthDue: openMonth.map((e) => dateToYmd(e.dueDate)).filter(Boolean).sort()[0] ?? null,
        oldDue: openOld.map((e) => dateToYmd(e.dueDate)).filter(Boolean).sort()[0] ?? null,
      };
      const overdueOpen = open.filter((e) => (dateToYmd(e.dueDate) ?? '') < today);
      const dueTodayOpen = open.filter((e) => dateToYmd(e.dueDate) === today);

      const unlaunched = active && g.contracts.some((c) => unlaunchedContractIds.has(c.id));
      const missingLink = activeContracts.some((c) => !c.asaasCustomerId);
      const invalidPhone = !normalizeBrPhone(phoneRaw);
      const missingPhone = active && invalidPhone;
      const missingInvoice = open.some((e) => e.asaasPaymentId && !e.invoiceUrl);
      const divergentEntries = entries.filter(isDivergent);
      const orphanAsaas = entries.filter(
        (e) =>
          e.status !== 'CANCELLED' &&
          e.asaasPaymentId &&
          !g.contracts.some((c) => c.id === e.contractId || (!!e.asaasCustomerId && c.asaasCustomerId === e.asaasCustomerId)),
      );
      const missing =
        divergentEntries.length > 0 ||
        (active && (missingLink || missingPhone || missingInvoice || !g.contracts.length)) ||
        orphanAsaas.some(isOpenEntry);
      const paidInFull = monthPaid.length > 0 && open.length === 0;

      // ── Inconsistências (auditoria: cadastro, contrato e cobrança não batem) ──
      const inconsistencies: QueueInconsistency[] = [];
      const inactiveContracts = g.contracts.filter((c) => !isContractActive(c));
      const inactiveOpenEntries = open.filter((e) => inactiveContracts.some((c) => c.id === e.contractId));
      const inactivePaidEntries = monthPaid.filter((e) => inactiveContracts.some((c) => c.id === e.contractId));
      const endedInMonth = inactiveContracts.some((c) => {
        const ended = dateToYmd(c.inactiveAt ?? c.cancelledAt);
        return !!ended && ended >= monthStart && ended <= monthEnd;
      });

      if (g.contracts.length && !g.contracts.some((c) => c.contactId) && !g.profile && !g.contact) {
        const located =
          g.contracts.some(
            (c) =>
              (normalizeBrPhone(c.clientPhone) && registeredPhones.has(normalizeBrPhone(c.clientPhone)!)) ||
              (emailKey(c.clientEmail) && registeredEmails.has(emailKey(c.clientEmail)!)) ||
              registeredNames.has(normalizeName(c.clientName)),
          ) || registeredNames.has(normalizeName(clientName));
        if (!located) {
          inconsistencies.push({
            kind: 'CONTRACT_WITHOUT_CLIENT',
            label: 'Contrato sem cadastro localizado',
            detail: 'Contrato sem contato vinculado e sem ficha/contato com mesmo nome, telefone ou e-mail. Localizar ou cadastrar o cliente.',
          });
        }
      }
      const profileActive = g.profile?.clientStatus === 'ACTIVE';
      const contactClient = !g.profile && g.contact?.type === 'CLIENT';
      if ((profileActive || contactClient) && !activeContracts.length && g.contracts.length) {
        // Contrato encerrado manda no status do cliente. Ficha ativa aqui é
        // divergência de cadastro duplicado, não cliente ativo sem contrato.
        inconsistencies.push({
          kind: 'PROFILE_ACTIVE_CONTRACT_INACTIVE',
          label: 'Cadastro ativo com contrato encerrado',
          detail: 'O contrato está encerrado e o cliente está inativo, mas a ficha do cadastro segue ativa. Marque o cadastro como inativo na fila ou reative o contrato se ele voltou.',
        });
      } else if ((profileActive || contactClient) && !activeContracts.length) {
        inconsistencies.push({
          kind: 'ACTIVE_CLIENT_WITHOUT_CONTRACT',
          label: 'Cliente ativo sem contrato no mês',
          detail: 'Cadastro ativo sem contrato no Financeiro: fora do contratado, da fila e da régua até cadastrar o contrato ou inativar o cadastro.',
        });
      }
      if (inactiveOpenEntries.length) {
        inconsistencies.push({
          kind: 'INACTIVE_WITH_OPEN_CHARGE',
          label: 'Cliente inativo com cobrança em aberto',
          detail: `${inactiveOpenEntries.length} cobrança(s) em aberto somando ${formatBRL(inactiveOpenEntries.reduce((s, e) => s + e.value, 0))}, fora da régua automática. Decidir com humano.`,
        });
      }
      if (inactivePaidEntries.length) {
        inconsistencies.push({
          kind: 'INACTIVE_PAID_IN_MONTH',
          label: endedInMonth ? 'Encerrado no mês' : 'Inativo com pagamento no mês',
          detail: endedInMonth
            ? `Encerrou no mês e pagou ${formatBRL(inactivePaidEntries.reduce((s, e) => s + e.value, 0))} no mês: receita preservada no recebido.`
            : `Pagou ${formatBRL(inactivePaidEntries.reduce((s, e) => s + e.value, 0))} no mês mesmo inativo: receita preservada no recebido, fora do contratado atual.`,
        });
      }
      if (divergentEntries.length) {
        const manualText = divergentEntries
          .map((e) => `${formatBRL(e.value)} vencendo em ${formatDateBR(dateToYmd(e.dueDate)!)}`)
          .join(', ');
        const asaasText = entries
          .filter((e) => e.asaasPaymentId && e.status !== 'CANCELLED' && inMonth(e))
          .map(
            (e) =>
              `${formatBRL(e.value)} vencendo em ${formatDateBR(dateToYmd(e.dueDate)!)} (${e.status === 'PAID' ? 'paga' : 'em aberto'} no Asaas)`,
          )
          .join(', ');
        inconsistencies.push({
          kind: 'ASAAS_DIVERGENCE',
          label: 'Divergência CRM x Asaas',
          detail:
            `Lançamento manual sem confirmação no Asaas: ${manualText}. ` +
            (asaasText
              ? `No Asaas consta ${asaasText}. `
              : 'Nenhuma cobrança correspondente foi localizada no Asaas. ') +
            'Não cobrar pelo lançamento manual: ele está fora de aberto, ação de hoje e régua. Conferir e cancelar o lançamento velho ou lançar a cobrança correta no Asaas.',
        });
      }
      if (unlaunched) {
        const hasPrevEntry = entries.some((e) => {
          const due = dateToYmd(e.dueDate) ?? '';
          return due >= prevMonth.start && due <= prevMonth.end;
        });
        const startedBeforePrev = activeContracts.some((c) => (dateToYmd(c.startsAt) ?? '9999') <= prevMonth.end);
        inconsistencies.push({
          kind: 'ACTIVE_WITHOUT_CHARGE',
          label: 'Cliente ativo sem cobrança lançada no mês',
          detail:
            !hasPrevEntry && startedBeforePrev
              ? 'Sem mensalidade lançada no mês anterior e no atual. Lançar a cobrança ou conferir o vínculo com o Asaas.'
              : 'Sem mensalidade lançada no mês. Lançar a cobrança ou conferir o vínculo com o Asaas.',
        });
      }
      if (invalidPhone && (active || open.length > 0)) {
        inconsistencies.push({
          kind: 'INVALID_PHONE',
          label: 'Telefone ausente ou incompleto',
          detail: phoneRaw
            ? `Telefone "${phoneRaw}" não é um WhatsApp brasileiro válido. Completar o cadastro antes de cobrar.`
            : 'Sem telefone de WhatsApp no cadastro. Completar antes de cobrar.',
        });
      }
      // Vencimento da cobrança aberta diferente do dia combinado do contrato
      // (ex.: combinado dia 30, fevereiro esperado no último dia, cobrança ainda dia 25).
      for (const c of activeContracts) {
        if (!c.dueDay) continue;
        const expected = dueDateForMonth(month, c.dueDay);
        const mismatch = entries.find(
          (e) => e.contractId === c.id && isOpenEntry(e) && (dateToYmd(e.dueDate) ?? '').startsWith(month) && dateToYmd(e.dueDate) !== expected,
        );
        if (mismatch && expected) {
          inconsistencies.push({
            kind: 'DUE_DAY_MISMATCH',
            label: 'Vencimento diferente do dia combinado',
            detail: `Contrato com vencimento dia ${c.dueDay} (esperado ${formatDateBR(expected)} neste mês), mas a cobrança em aberto vence em ${formatDateBR(dateToYmd(mismatch.dueDate)!)}. Ajustar no Asaas ou corrigir o dia combinado no contrato.`,
          });
        }
      }
      // Contrato ativo sem início/renovação/reajuste gravados: flag própria, sem
      // inventar data. Uma por cliente, mesmo com vários contratos sem data.
      const missingDateContracts = activeContracts.filter((c) => contractSchedule(c, today).missingDates);
      if (missingDateContracts.length) {
        inconsistencies.push({
          kind: 'CONTRACT_MISSING_DATES',
          label: 'Renovação/reajuste sem data',
          detail: `${missingDateContracts.length} contrato(s) ativo(s) sem data de renovação ou de reajuste anual gravada. Completar em Prazo e reajuste com a data real de início, sem data inventada.`,
        });
      }
      // Renovação e reajuste anual: alerta 60, 30 e 7 dias antes, sem mexer no Asaas.
      for (const c of activeContracts) {
        const s = contractSchedule(c, today);
        if (s.renewalAlert) {
          inconsistencies.push({
            kind: 'RENEWAL_SOON',
            label: `Renovação em ${s.renewalDays} dia(s)`,
            detail: `Contrato ${c.serviceType} renova em ${formatDateBR(s.renewalAt!)} (prazo de ${s.termMonths} meses${s.autoRenew ? ', renovação automática' : ', sem renovação automática'}). Conferir com o cliente antes.`,
          });
        }
        if (s.adjustmentAlert) {
          inconsistencies.push({
            kind: 'ADJUSTMENT_SOON',
            label: `Reajuste anual em ${s.adjustmentDays} dia(s)`,
            detail: `Reajuste em ${formatDateBR(s.nextAdjustmentAt!)} por ${s.adjustmentIndex}${s.adjustmentFloorPercent !== null ? ` com piso de ${s.adjustmentFloorPercent}%` : ''}: de ${formatBRL(s.currentValue)}${s.estimatedValue !== null ? ` para cerca de ${formatBRL(s.estimatedValue)} pelo piso` : ''}. Valor no Asaas não muda sozinho, ajustar manualmente após combinar.`,
          });
        }
      }
      if (orphanAsaas.length) {
        const first = orphanAsaas[0];
        inconsistencies.push({
          kind: 'ASAAS_CHARGE_WITHOUT_CONTRACT',
          label: 'Cobrança do Asaas sem contrato no CRM',
          detail: `${orphanAsaas.length} cobrança(s) somando ${formatBRL(orphanAsaas.reduce((s, e) => s + e.value, 0))} (primeira vence em ${formatDateBR(dateToYmd(first.dueDate)!)}). Vincular a um contrato ou cadastrar o cliente.`,
        });
      }

      // ── Próxima ação ──
      const replied = notices.find((n) => n.status === 'REPLIED' && open.length > 0);
      const human = notices.find((n) => n.status === 'HUMAN');
      const noticeUsesAsaasOnly = (n: QueueNotice) =>
        n.entryIds.length > 0 &&
        n.entryIds.every((id) => {
          const e = entries.find((x) => x.id === id);
          return !!e?.asaasPaymentId && !isDivergent(e);
        });
      const pending = notices
        .filter((n) => n.status === 'PENDING_APPROVAL' && noticeUsesAsaasOnly(n))
        .sort((a, b) => (iso(a.scheduledFor) ?? '').localeCompare(iso(b.scheduledFor) ?? ''))[0];
      const approved = notices
        .filter((n) => n.status === 'APPROVED' && noticeUsesAsaasOnly(n))
        .sort((a, b) => (iso(a.scheduledFor) ?? '').localeCompare(iso(b.scheduledFor) ?? ''))[0];

      type NextAction = { kind: string; label: string; dueAt: string; noticeId?: string } | null;
      let nextAction: NextAction = null;
      let urgency = 'OK';

      if (!active) {
        if (orphanAsaas.some(isOpenEntry) && !inactiveContracts.length) {
          urgency = 'MISSING';
          nextAction = {
            kind: 'FIX_LINK',
            label: 'Cobrança do Asaas sem contrato: vincular ou cadastrar o cliente',
            dueAt: nineAmFortaleza(today).toISOString(),
          };
        } else if (open.length) {
          urgency = 'INACTIVE_EXCEPTION';
          nextAction = {
            kind: 'INACTIVE_EXCEPTION',
            label: 'Cliente inativo com cobrança em aberto: decidir com humano',
            dueAt: nineAmFortaleza(today).toISOString(),
          };
        } else if (divergentEntries.length) {
          urgency = 'MISSING';
          nextAction = {
            kind: 'FIX_LINK',
            label: 'Divergência CRM x Asaas: conferir e cancelar o lançamento manual, sem cobrar',
            dueAt: nineAmFortaleza(today).toISOString(),
          };
        } else {
          urgency = inactivePaidEntries.length ? 'PAID' : 'INACTIVE';
        }
      } else if (replied) {
        urgency = 'REPLIED';
        nextAction = {
          kind: 'REPLIED',
          label: 'Cliente respondeu: atender no financeiro, régua pausada',
          dueAt: iso(replied.repliedAt) ?? now.toISOString(),
          noticeId: replied.id,
        };
      } else if (human) {
        urgency = 'HUMAN';
        nextAction = {
          kind: 'HUMAN',
          label: 'Cinco dias úteis sem pagar: conversa humana, sem novo aviso automático',
          dueAt: iso(human.scheduledFor) ?? now.toISOString(),
          noticeId: human.id,
        };
      } else if (billingPaused) {
        urgency = 'PAUSED';
        nextAction = {
          kind: 'PAUSED',
          label: billingPauseReason ? `Régua pausada: ${billingPauseReason}` : 'Régua pausada',
          dueAt: nineAmFortaleza(today).toISOString(),
        };
      } else if (!activeContracts.length && (profileActive || contactClient)) {
        urgency = overdueOpen.length ? 'OVERDUE' : 'MISSING';
        nextAction = {
          kind: divergentEntries.length && !open.length ? 'FIX_LINK' : 'CREATE_CONTRACT',
          label:
            divergentEntries.length && !open.length
              ? 'Divergência CRM x Asaas: conferir e cancelar o lançamento manual, sem cobrar'
              : overdueOpen.length
                ? 'Cobrança vencida e cliente ativo sem contrato: vincular ou cadastrar o contrato e cobrar'
                : 'Cliente ativo sem contrato: cadastrar contrato ou inativar o cadastro',
          dueAt: nineAmFortaleza(today).toISOString(),
        };
      } else if (divergentEntries.length && !open.length) {
        urgency = 'MISSING';
        nextAction = {
          kind: 'FIX_LINK',
          label: 'Divergência CRM x Asaas: conferir e cancelar o lançamento manual, sem cobrar',
          dueAt: nineAmFortaleza(today).toISOString(),
        };
      } else if (pending) {
        urgency = (dateToYmd(pending.scheduledFor) ?? today) <= today ? 'TODAY' : 'WEEK';
        // scheduledFor é 12h UTC do dia do disparo; dateToYmd lê o dia certo
        nextAction = {
          kind: 'APPROVE_NOTICE',
          label: 'Aviso da régua aguardando aprovação',
          dueAt: iso(pending.scheduledFor) ?? now.toISOString(),
          noticeId: pending.id,
        };
      } else if (approved) {
        urgency = 'TODAY';
        nextAction = {
          kind: 'SEND_NOTICE',
          label: 'Aviso aprovado, pronto para enviar',
          dueAt: iso(approved.scheduledFor) ?? now.toISOString(),
          noticeId: approved.id,
        };
      } else if (open.length) {
        // Sem aviso montado: ou a etapa já chegou (gerar), ou está programada (esperar),
        // ou falta vínculo/telefone/link para a régua rodar.
        const eligibleItems = open
          .filter((entry) => !!entry.asaasPaymentId)
          .map((entry) => {
            const contract = entry.contractId ? contractById.get(entry.contractId) : undefined;
            if (!contract) return null;
            const elig = contractEligibleForBilling(contract, contract.contactPhone || phoneRaw);
            return elig.ok ? { entry, clientKey: g.key } : null;
          })
          .filter(Boolean) as { entry: QueueEntry; clientKey: string }[];
        const noticeGroups = groupEntriesForNotices(eligibleItems);
        let generate: { date: string } | null = null;
        let wait: { date: string } | null = null;
        for (const ng of noticeGroups) {
          const schedule = scheduleForDueDate(ng.dueDate);
          const current = currentStage(schedule, today);
          const upcoming = nextStage(schedule, today);
          if (current && current.stage !== 'HUMAN_5BD') generate = { date: current.date };
          else if (current?.stage === 'HUMAN_5BD') generate = { date: current.date };
          else if (upcoming && (!wait || upcoming.date < wait.date)) wait = { date: upcoming.date };
        }
        if (generate) {
          urgency = overdueOpen.length ? 'OVERDUE' : 'TODAY';
          nextAction = {
            kind: 'GENERATE_NOTICE',
            label: 'Atualizar a fila para gerar o aviso devido',
            dueAt: nineAmFortaleza(generate.date).toISOString(),
          };
        } else if (overdueOpen.length || dueTodayOpen.length) {
          // Vencido/vencendo sem aviso montado nunca fica sem ação sugerida, mesmo
          // quando a régua não alcança por vínculo, telefone ou link faltando.
          urgency = overdueOpen.length ? 'OVERDUE' : 'TODAY';
          nextAction = {
            kind: missing ? 'FIX_LINK' : 'OVERDUE_CHARGE',
            label: missingInvoice
              ? 'Cobrança vencida sem link de fatura: sincronizar com o Asaas e cobrar'
              : missingLink
                ? 'Cobrança vencida e contrato sem cliente do Asaas vinculado: vincular e cobrar'
                : missingPhone
                  ? 'Cobrança vencida e telefone de WhatsApp ausente ou inválido: corrigir e cobrar'
                  : 'Cobrança vencida: cobrar hoje ou atualizar a fila para gerar o aviso',
            dueAt: nineAmFortaleza(today).toISOString(),
          };
        } else if (missing) {
          urgency = 'MISSING';
          nextAction = {
            kind: 'FIX_LINK',
            label: divergentEntries.length
              ? 'Divergência CRM x Asaas: conferir o lançamento manual; cobrar só pela cobrança do Asaas'
              : missingInvoice
                ? 'Cobrança sem link de fatura: sincronizar com o Asaas'
                : missingLink
                  ? 'Contrato sem cliente do Asaas vinculado'
                  : 'Telefone de WhatsApp ausente ou inválido',
            dueAt: nineAmFortaleza(today).toISOString(),
          };
        } else if (wait) {
          urgency = wait.date <= weekEnd ? 'WEEK' : 'OK';
          nextAction = {
            kind: 'WAIT_NOTICE',
            label: 'Próximo aviso da régua programado',
            dueAt: nineAmFortaleza(wait.date).toISOString(),
          };
        }
      } else if (unlaunched && missing) {
        urgency = 'MISSING';
        nextAction = {
          kind: 'FIX_LINK',
          label: missingLink ? 'Contrato sem cliente do Asaas vinculado' : 'Telefone de WhatsApp ausente ou inválido',
          dueAt: nineAmFortaleza(today).toISOString(),
        };
      } else if (unlaunched) {
        urgency = 'UNLAUNCHED';
        nextAction = {
          kind: 'LAUNCH_CHARGE',
          label: 'Contrato ativo sem cobrança lançada no mês',
          dueAt: nineAmFortaleza(month === currentMonth ? today : monthStart).toISOString(),
        };
      } else if (paidInFull) {
        urgency = 'PAID';
      }

      // ── Seções ──
      if (inconsistencies.length) sections.inconsistencies.push(g.key);
      if (!active) {
        // Cobrança órfã sem cadastro não é "cliente inativo": fica nas inconsistências.
        const knownClient = g.contracts.length > 0 || g.profile?.clientStatus === 'INACTIVE' || g.contact?.type === 'CLIENT';
        if (knownClient) sections.inactive.push(g.key);
        if (inactiveOpenEntries.length) sections.inactiveExceptions.push(g.key);
        if (missing) sections.missing.push(g.key);
      } else {
        const dueDay = nextAction ? dateToYmd(nextAction.dueAt) : null;
        const alwaysToday = ['REPLIED', 'HUMAN', 'SEND_NOTICE'];
        const datedToday = ['APPROVE_NOTICE', 'GENERATE_NOTICE'];
        if (
          !billingPaused &&
          ((overdueOpen.length > 0 || dueTodayOpen.length > 0) ||
            (nextAction &&
              (alwaysToday.includes(nextAction.kind) ||
                (datedToday.includes(nextAction.kind) && dueDay && dueDay <= today))))
        ) {
          sections.actionToday.push(g.key);
        } else if (
          (nextAction && dueDay && dueDay > today && dueDay <= weekEnd && nextAction.kind !== 'PAUSED') ||
          open.some((e) => {
            const due = dateToYmd(e.dueDate) ?? '';
            return due > today && due <= weekEnd;
          })
        ) {
          if (!billingPaused) sections.thisWeek.push(g.key);
        }
        if (unlaunched) sections.unlaunched.push(g.key);
        if (missing) sections.missing.push(g.key);
      }
      if (paidInFull || inactivePaidEntries.length) sections.paid.push(g.key);

      const dedupedInconsistencies = inconsistencies.filter(
        (i, idx) =>
          inconsistencies.findIndex((j) => j.kind === i.kind && j.label === i.label && j.detail === i.detail) === idx,
      );
      return {
        key: g.key,
        contactId: withContact?.contactId ?? g.profile?.contactId ?? g.contact?.id ?? null,
        clientName,
        contactName,
        phone,
        email,
        active,
        profileId: g.profile?.id ?? null,
        profileStatus: g.profile?.clientStatus ?? null,
        contactType: g.contact?.type ?? null,
        inactiveAt,
        inactiveReason,
        billingPaused,
        billingPauseReason,
        services: [...new Set(relevant.map((c) => SERVICE_LABELS[c.serviceType] ?? c.serviceType))],
        contracts: g.contracts.map((c) => ({
          id: c.id,
          serviceType: c.serviceType,
          serviceLabel: SERVICE_LABELS[c.serviceType] ?? c.serviceType,
          monthlyValue: round2(c.monthlyValue),
          status: c.status,
          active: isContractActive(c),
          linked: !!c.asaasCustomerId,
          asaasCustomerId: c.asaasCustomerId,
          contactId: c.contactId,
          phone: firstValidBrPhone([c.contactPhone, c.clientPhone]) ?? c.contactPhone ?? c.clientPhone,
          billingPaused: c.billingPaused,
          inactiveAt: iso(c.inactiveAt ?? c.cancelledAt),
          inactiveReason: c.inactiveReason ?? c.cancellationReason,
          dueDay: c.dueDay ?? null,
          expectedDueDate: dueDateForMonth(month, c.dueDay),
          startsAt: dateToYmd(c.startsAt),
          schedule: contractSchedule(c, today),
        })),
        // Mês atual + abertas de meses anteriores; pago do mês anterior só serve
        // para detectar cliente ativo sem cobrança nos dois meses.
        entries: entries
          .filter((e) => {
            const due = dateToYmd(e.dueDate) ?? '';
            // Cancelado antigo continua visível no histórico do cliente, fora
            // de aberto, vencido, fila de ação e régua.
            return due <= monthEnd && (due >= monthStart || isOpenEntry(e) || e.status === 'CANCELLED');
          })
          .map((e) => serializeEntry(e, isDivergent(e))),
        notices: notices.map(serializeNotice),
        lastNotice: lastNotice ? serializeNotice(lastNotice) : null,
        lastNoticeAt: lastNotice ? (iso(lastNotice.sentAt) ?? iso(lastNotice.createdAt)) : null,
        nextAction,
        urgency,
        totals,
        inconsistencies: dedupedInconsistencies,
        linkCandidates: [] as { contactId: string; name: string; reason: string }[],
      };
    });

  // Vínculo assistido contrato sem cadastro x cadastro ativo, com ou sem contrato:
  // sugere por nome parecido, nunca vincula sozinho. Confirmação é humana na UI.
  const genericTokens = new Set(['exemplo', 'cliente', 'contato', 'loja', 'moda', 'feminina', 'masculina']);
  const tokensOf = (name: string | null | undefined) =>
    new Set(normalizeName(name ?? '').split(' ').filter((t) => t.length >= 4 && !genericTokens.has(t)));
  // Cadastro ativo pode receber vários contratos: quem já tem G. Redes continua
  // candidato para vincular o segundo contrato, como G. Anúncios.
  const cadastroSemContrato = clients.filter((c) => c.contactId && c.active);
  for (const c of clients) {
    if (!c.contracts.some((ct) => ct.active && !ct.contactId)) continue;
    const mine = new Set([...tokensOf(c.clientName), ...tokensOf(c.contactName)]);
    c.linkCandidates = cadastroSemContrato
      .filter((o) => o.key !== c.key && o.contactId)
      .map((o) => {
        const theirs = new Set([...tokensOf(o.clientName), ...tokensOf(o.contactName)]);
        const shared = [...mine].filter((t) => theirs.has(t));
        return shared.length
          ? { contactId: o.contactId!, name: o.clientName, reason: `nome parecido: ${shared.join(', ')}` }
          : null;
      })
      .filter(Boolean) as { contactId: string; name: string; reason: string }[];
  }

  const URGENCY_RANK: Record<string, number> = {
    REPLIED: 0, HUMAN: 1, OVERDUE: 2, TODAY: 3, MISSING: 4, UNLAUNCHED: 5,
    WEEK: 6, PAUSED: 7, OK: 8, PAID: 9, INACTIVE_EXCEPTION: 10, INACTIVE: 11,
  };
  clients.sort(
    (a, b) =>
      (URGENCY_RANK[a.urgency] ?? 8) - (URGENCY_RANK[b.urgency] ?? 8) ||
      (a.totals.monthDue ?? a.nextAction?.dueAt ?? '9999').localeCompare(
        b.totals.monthDue ?? b.nextAction?.dueAt ?? '9999',
      ) ||
      (b.totals.overdueMonth ?? 0) - (a.totals.overdueMonth ?? 0) ||
      (b.totals.openOld ?? 0) - (a.totals.openOld ?? 0) ||
      a.clientName.localeCompare(b.clientName, 'pt-BR'),
  );

  // Filtro de status: ativos (mais exceções que precisam de decisão: inativo com
  // cobrança aberta, inativo pago no mês e cobrança órfã), inativos ou todos.
  // Seções só apontam para clientes devolvidos.
  const included = clients.filter((c) => {
    if (statusFilter === 'all') return true;
    if (statusFilter === 'inactive') return !c.active;
    return (
      c.active ||
      c.inconsistencies.some((i) =>
        ['INACTIVE_WITH_OPEN_CHARGE', 'INACTIVE_PAID_IN_MONTH', 'ASAAS_CHARGE_WITHOUT_CONTRACT', 'ASAAS_DIVERGENCE'].includes(i.kind),
      )
    );
  });
  // Contagem do cabeçalho = flags visíveis na lista devolvida (filtro aplicado e
  // deduplicadas), nunca o total global escondido atrás do filtro de status.
  // Cards seguem o filtro de status e somam clientes já agrupados/deduplicados:
  // segundo contrato conta uma vez, manual divergente e cobrança repetida fora.
  cards.contracted = round2(included.reduce((s, c) => s + c.totals.contracted, 0));
  if (statusFilter === 'inactive') cards.billedAsaas = round2(included.reduce((s, c) => s + c.totals.billed, 0));
  cards.received = round2(included.reduce((s, c) => s + c.totals.received, 0));
  const includedReceived = included.flatMap((c) => c.entries).filter((e) => inMonth(e as any) && e.status === 'PAID' && !e.divergent);
  cards.receivedPix = round2(includedReceived.filter((e) => receivedBucket(e.paymentMethod) === 'pix').reduce((s, e) => s + e.value, 0));
  cards.receivedCash = round2(includedReceived.filter((e) => receivedBucket(e.paymentMethod) === 'cash').reduce((s, e) => s + e.value, 0));
  cards.receivedOther = round2(includedReceived.filter((e) => receivedBucket(e.paymentMethod) === 'other').reduce((s, e) => s + e.value, 0));
  cards.openOverdue = round2(included.filter((c) => c.active || !c.contracts.length).reduce((s, c) => s + c.totals.overdue, 0));
  cards.openUpcoming = round2(included.filter((c) => c.active || !c.contracts.length).reduce((s, c) => s + c.totals.upcoming, 0));
  const includedUnlaunched = contractsInput.filter(
    (c) => unlaunchedContractIds.has(c.id) && included.some((client) => client.contracts.some((ct) => ct.id === c.id)),
  );
  cards.unlaunchedCount = includedUnlaunched.length;
  cards.unlaunchedValue = round2(includedUnlaunched.reduce((s, c) => s + c.monthlyValue, 0));
  cards.inconsistencyCount = included.reduce((s, c) => s + c.inconsistencies.length, 0);
  (cards as any).inconsistencyClientCount = included.filter((c) => c.inconsistencies.length > 0).length;
  const includedKeys = new Set(included.map((c) => c.key));
  const order = new Map(clients.map((c, i) => [c.key, i]));
  for (const key of Object.keys(sections) as (keyof typeof sections)[]) {
    sections[key] = sections[key]
      .filter((k) => includedKeys.has(k))
      .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  }

  return {
    month,
    generatedAt: now.toISOString(),
    mode: 'APPROVAL' as const,
    autoSend: false as const,
    cards,
    sections,
    clients: included,
    templates: BILLING_TEMPLATES,
  };
}
