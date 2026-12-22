// Teste das regras da fila do Financeiro com dados de exemplo: `npm run test:billing`
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  BILLING_TEMPLATES,
  billingGreetingName,
  firstName,
  addMonthsYmd,
  cancelledEntryDescription,
  classifyLifecycle,
  contractSchedule,
  contractCountsInMonth,
  contractEligibleForBilling,
  contractMatchesContact,
  currentStage,
  dateToYmd,
  dueDateForMonth,
  easterSunday,
  groupEntriesForNotices,
  isBusinessDay,
  isNationalHoliday,
  isValidBrPhone,
  manualEntryCancellationBlock,
  nineAmFortaleza,
  normalizeBrPhone,
  paymentMethodOf,
  receivedBucket,
  renderTemplate,
  scheduleForDueDate,
  templateByName,
  todayFortaleza,
  ymdToDate,
} from './billing-rules';
import { QueueContract, QueueEntry, QueueNotice, buildQueue, monthFinancialTotals } from './billing-queue';

test('saudação do Financeiro usa nome da pessoa, nunca da empresa', () => {
  assert.equal(firstName('Flora Minha', 'Flora Minha'), 'pessoal');
  assert.equal(firstName('Mariana Elleri (Flora Minha)'), 'Mariana');
  // Ficha com responsável: Mariana, mesmo com contato ainda como Flora Minha
  assert.equal(billingGreetingName({
    profileName: 'Mariana Elleri', profileBrand: 'Flora Minha',
    contactName: 'Flora Minha', clientName: 'Flora Minha',
  }), 'Mariana');
  // Sem pessoa confirmada: neutro, nunca a marca
  assert.equal(billingGreetingName({ contactName: 'GLAMFITX', clientName: 'GLAMFITX' }), 'pessoal');
  assert.equal(billingGreetingName({ contactName: 'Brenno', clientName: 'Allit' }), 'Brenno');
});

test('dia de vencimento combinado: fevereiro cai no último dia e março retoma', () => {
  assert.equal(dueDateForMonth('2026-12', 30), '2026-12-30');
  assert.equal(dueDateForMonth('2027-01', 30), '2027-01-30');
  assert.equal(dueDateForMonth('2027-02', 30), '2027-02-28'); // fevereiro sem dia 30
  assert.equal(dueDateForMonth('2027-03', 30), '2027-03-30'); // março volta ao dia 30
  assert.equal(dueDateForMonth('2028-02', 30), '2028-02-29'); // ano bissexto
  assert.equal(dueDateForMonth('2027-02', 31), '2027-02-28');
  assert.equal(dueDateForMonth('2027-04', 31), '2027-04-30');
  assert.equal(dueDateForMonth('2027-02', null), null);
});

test('renovação e reajuste: prazo de 6 meses, reajuste em 12, alertas 60/30/7, sem data inventada', () => {
  assert.equal(addMonthsYmd('2026-12-21', 6), '2027-06-21');
  assert.equal(addMonthsYmd('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonthsYmd('2026-12-21', 12), '2027-12-21');
  const s = contractSchedule(
    { monthlyValue: 2000, termMonths: 6, autoRenew: true, renewalAt: '2027-01-15', nextAdjustmentAt: '2027-06-21', adjustmentIndex: 'IPCA', adjustmentFloorPercent: 5, listValue: 2500 },
    '2026-12-21',
  );
  assert.equal(s.renewalDays, 25);
  assert.equal(s.renewalAlert, 30);
  assert.equal(s.adjustmentAlert, null);
  assert.equal(s.estimatedValue, 2100);
  assert.equal(s.missingDates, false);
  const semData = contractSchedule({ monthlyValue: 2000 }, '2026-12-21');
  assert.equal(semData.renewalAt, null);
  assert.equal(semData.nextAdjustmentAt, null);
  assert.equal(semData.missingDates, true);
  assert.equal(semData.estimatedValue, null);
  assert.equal(contractSchedule({ monthlyValue: 1, renewalAt: '2026-12-28' }, '2026-12-21').renewalAlert, 7);
  assert.equal(contractSchedule({ monthlyValue: 1, renewalAt: '2027-02-19' }, '2026-12-21').renewalAlert, 60);
});

test('feriados nacionais fixos e móveis (Sexta Santa e Corpus Christi)', () => {
  assert.equal(easterSunday(2026), '2026-04-05');
  assert.equal(easterSunday(2027), '2027-03-28');
  assert.equal(isNationalHoliday('2026-04-03'), true); // Sexta Santa 2026
  assert.equal(isNationalHoliday('2026-06-04'), true); // Corpus Christi 2026
  assert.equal(isNationalHoliday('2026-12-25'), true);
  assert.equal(isNationalHoliday('2026-11-20'), true); // Consciência Negra
  assert.equal(isNationalHoliday('2026-12-24'), false); // véspera: sem disparo, mas não é feriado
  assert.equal(isBusinessDay('2026-12-24'), false); // 24/12 sem disparo
  assert.equal(isBusinessDay('2026-12-31'), false); // 31/12 sem disparo
  assert.equal(isBusinessDay('2026-12-20'), false); // domingo
  assert.equal(isBusinessDay('2026-12-22'), true);
});

test('régua: vencimento em domingo empurra para segunda, sem tratar como atraso', () => {
  const s = scheduleForDueDate('2026-12-20');
  assert.equal(s.adjustedDue, '2026-12-21');
  assert.deepEqual(
    s.stages.map((x) => [x.stage, x.date, x.templateName]),
    [
      ['BEFORE_3', '2026-12-17', 'financeiro_lembrete_antes'],
      ['DUE', '2026-12-21', 'financeiro_vencimento_fim_semana'],
      ['AFTER_2BD', '2026-12-23', 'financeiro_atraso_2_dias'],
      ['HUMAN_5BD', '2026-12-30', null],
    ],
  );
  assert.equal(s.stages[1].scheduledFor.toISOString(), '2026-12-21T12:00:00.000Z'); // 9h Fortaleza
});

test('régua: semana de Natal (24, 25 e 31/12 sem disparo)', () => {
  const bruna = scheduleForDueDate('2026-12-24');
  assert.deepEqual(
    bruna.stages.map((x) => [x.stage, x.date, x.templateName]),
    [
      ['BEFORE_3', '2026-12-21', 'financeiro_lembrete_antes'],
      ['DUE', '2026-12-23', 'financeiro_lembrete_antes'], // antecipa: não cobra na véspera
      ['AFTER_2BD', '2026-12-29', 'financeiro_atraso_2_dias'],
      ['HUMAN_5BD', '2027-01-05', null],
    ],
  );
  const marry = scheduleForDueDate('2026-12-25');
  assert.deepEqual(
    marry.stages.map((x) => [x.stage, x.date, x.templateName]),
    [
      ['BEFORE_3', '2026-12-22', 'financeiro_lembrete_antes'],
      ['DUE', '2026-12-28', 'financeiro_vencimento_fim_semana'],
      ['AFTER_2BD', '2026-12-30', 'financeiro_atraso_2_dias'],
      ['HUMAN_5BD', '2027-01-06', null],
    ],
  );
  const felipe = scheduleForDueDate('2026-12-31');
  assert.deepEqual(
    felipe.stages.map((x) => [x.stage, x.date]),
    [
      ['BEFORE_3', '2026-12-28'],
      ['DUE', '2026-12-30'],
      ['AFTER_2BD', '2027-01-05'],
      ['HUMAN_5BD', '2027-01-08'],
    ],
  );
});

test('régua: aviso de 3 dias antes antecipa fim de semana; etapa vigente é a última devida', () => {
  const s = scheduleForDueDate('2026-12-22'); // terça; 3 dias antes é sábado
  assert.equal(s.stages[0].date, '2026-12-18'); // sexta anterior
  assert.equal(s.stages[1].templateName, 'financeiro_vencimento');
  assert.equal(s.stages[2].date, '2026-12-28'); // 2 dias úteis: 23 e 28
  assert.equal(currentStage(s, '2026-12-17'), null);
  assert.equal(currentStage(s, '2026-12-21')?.stage, 'BEFORE_3');
  assert.equal(currentStage(s, '2026-12-22')?.stage, 'DUE');
  assert.equal(currentStage(s, '2027-02-01')?.stage, 'HUMAN_5BD'); // atraso antigo: só humano
});

test('datas: dia civil não volta um (meia-noite UTC, legado ao meio-dia, 9h Fortaleza)', () => {
  assert.equal(dateToYmd(ymdToDate('2026-12-20')), '2026-12-20');
  assert.equal(dateToYmd(new Date('2026-12-20T12:00:00Z')), '2026-12-20'); // legado
  assert.equal(dateToYmd('2026-12-20'), '2026-12-20');
  assert.equal(nineAmFortaleza('2026-12-22').toISOString(), '2026-12-22T12:00:00.000Z');
  assert.equal(todayFortaleza(new Date('2026-12-22T02:30:00Z')), '2026-12-21'); // 23h30 em Fortaleza
  assert.equal(todayFortaleza(new Date('2026-12-22T12:00:00Z')), '2026-12-22');
});

test('templates: assinatura Financeiro, Pix, variáveis nome/valor/data/link, sem travessão', () => {
  assert.deepEqual(
    BILLING_TEMPLATES.map((t) => t.name),
    ['financeiro_lembrete_antes', 'financeiro_vencimento', 'financeiro_vencimento_fim_semana', 'financeiro_atraso_2_dias'],
  );
  for (const t of BILLING_TEMPLATES) {
    assert.equal(t.category, 'UTILITY');
    assert.equal(t.language, 'pt_BR');
    assert.deepEqual(t.variables, ['nome', 'valor', 'data', 'link']);
    assert.ok(t.body.startsWith('*Financeiro*:\nOi, {{1}}'), t.name);
    assert.ok(t.body.includes('Pix'), t.name);
    for (const v of ['{{1}}', '{{2}}', '{{3}}', '{{4}}']) assert.ok(t.body.includes(v), `${t.name} ${v}`);
    assert.ok(!t.body.includes('—'), t.name);
  }
  const preview = renderTemplate(templateByName('financeiro_lembrete_antes')!.body, {
    nome: 'Cliente Exemplo',
    valor: 'R$ 2.450,00',
    data: '24/12/2026',
    link: 'https://exemplo/fatura',
  });
  assert.match(preview, /^\*Financeiro\*:\nOi, Cliente Exemplo, tudo bem\? Passando para lembrar que a mensalidade da Dua de R\$ 2\.450,00 vence em 24\/12\/2026\./);
});

test('agrupamento: mesmo cliente e vencimento vira uma mensagem só', () => {
  const groups = groupEntriesForNotices([
    { clientKey: 'asaas:lojaDois', entry: { id: 'e1', contractId: 'c1', value: 800, status: 'PENDING', dueDate: '2026-12-20', invoiceUrl: 'https://exemplo/1' } },
    { clientKey: 'asaas:lojaDois', entry: { id: 'e2', contractId: 'c2', value: 1762.2, status: 'OVERDUE', dueDate: '2026-12-20', invoiceUrl: 'https://exemplo/2' } },
    { clientKey: 'asaas:lojaDois', entry: { id: 'e3', contractId: 'c1', value: 500, status: 'PENDING', dueDate: '2027-01-20', invoiceUrl: 'https://exemplo/3' } },
    { clientKey: 'asaas:lojaDois', entry: { id: 'e4', contractId: 'c1', value: 900, status: 'PAID', dueDate: '2026-12-20', invoiceUrl: 'https://exemplo/4' } },
    { clientKey: 'asaas:semlink', entry: { id: 'e5', contractId: 'c3', value: 900, status: 'PENDING', dueDate: '2026-12-20', invoiceUrl: null } },
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].amount, 2562.2);
  assert.deepEqual(groups[0].entries.map((e) => e.id), ['e1', 'e2']);
  assert.deepEqual(groups[0].invoiceUrls, ['https://exemplo/1', 'https://exemplo/2']);
  assert.deepEqual(groups[0].contractIds, ['c1', 'c2']);
});

test('elegibilidade: só ativo, vinculado, sem pausa e com telefone válido', () => {
  const base = { id: 'c1', clientName: 'Cliente', status: 'ACTIVE', asaasCustomerId: 'cus_1', clientPhone: '85989011558' };
  assert.equal(contractEligibleForBilling(base).ok, true);
  assert.equal(contractEligibleForBilling(base).phone, '+5585989011558');
  assert.equal(contractEligibleForBilling({ ...base, status: 'FINISHED' }).reason, 'inactive');
  assert.equal(contractEligibleForBilling({ ...base, billingPaused: true }).reason, 'paused');
  assert.equal(contractEligibleForBilling({ ...base, asaasCustomerId: null }).reason, 'unlinked');
  assert.equal(contractEligibleForBilling({ ...base, clientPhone: '123' }).reason, 'no_phone');
  assert.equal(contractEligibleForBilling({ ...base, clientPhone: null }, '+55 85 98901-1558').ok, true);
  assert.equal(isValidBrPhone('(85) 98901-1558'), true);
  assert.equal(isValidBrPhone('85999999999'), false);
  assert.equal(normalizeBrPhone('85 4002-8922'), '+558540028922');
  assert.equal(normalizeBrPhone(''), null);
});

test('inativo fora do contratado do mês corrente, histórico anterior conta', () => {
  const inactive = { status: 'FINISHED', inactiveAt: new Date('2026-11-15T00:00:00Z'), cancelledAt: null };
  assert.equal(contractCountsInMonth(inactive, '2026-12', '2026-12'), false);
  assert.equal(contractCountsInMonth(inactive, '2027-01', '2026-12'), false);
  assert.equal(contractCountsInMonth(inactive, '2026-11', '2026-12'), true);
  assert.equal(contractCountsInMonth(inactive, '2026-10', '2026-12'), true);
  assert.equal(contractCountsInMonth({ status: 'ACTIVE', inactiveAt: null, cancelledAt: null }, '2026-12', '2026-12'), true);
});

test('forma de pagamento: dinheiro, Pix e outros baldes do recebido', () => {
  assert.equal(paymentMethodOf({ status: 'RECEIVED_IN_CASH', billingType: 'BOLETO' }), 'CASH');
  assert.equal(paymentMethodOf({ status: 'RECEIVED', billingType: 'PIX' }), 'PIX');
  assert.equal(paymentMethodOf({ status: 'PENDING', billingType: 'UNDEFINED' }), null);
  assert.equal(receivedBucket('PIX'), 'pix');
  assert.equal(receivedBucket('CASH'), 'cash');
  assert.equal(receivedBucket('BOLETO'), 'other');
  assert.equal(receivedBucket(null), 'other');
});

test('lifecycle da página do contato e casamento seguro de contrato sem vínculo', () => {
  assert.equal(classifyLifecycle([{ status: 'ACTIVE' }, { status: 'FINISHED' }]), 'ACTIVE_CLIENT');
  assert.equal(classifyLifecycle([{ status: 'FINISHED' }]), 'INACTIVE_CLIENT');
  assert.equal(classifyLifecycle([{ status: 'CANCELLED' }]), 'INACTIVE_CLIENT');
  assert.equal(classifyLifecycle([]), 'LEAD'); // cobrança avulsa não vira cliente
  // Ficha do cliente também define o lifecycle
  assert.equal(classifyLifecycle([], 'ACTIVE'), 'ACTIVE_CLIENT');
  assert.equal(classifyLifecycle([{ status: 'FINISHED' }], 'ACTIVE'), 'INACTIVE_CLIENT'); // contrato encerrado manda, ficha duplicada não reativa
  assert.equal(classifyLifecycle([], 'INACTIVE'), 'INACTIVE_CLIENT');
  assert.equal(classifyLifecycle([{ status: 'ACTIVE' }], 'INACTIVE'), 'ACTIVE_CLIENT');

  const contact = { id: 'ct1', phone: '+5585989011558', email: 'contato@exemplo.com' };
  assert.equal(contractMatchesContact({ contactId: 'ct1' }, contact), true);
  assert.equal(contractMatchesContact({ contactId: 'outro', clientPhone: '85989011558' }, contact), false);
  assert.equal(contractMatchesContact({ contactId: null, clientPhone: '(85) 98901-1558' }, contact), true);
  assert.equal(contractMatchesContact({ contactId: null, clientEmail: ' Contato@Exemplo.com ' }, contact), true);
  assert.equal(contractMatchesContact({ contactId: null, clientPhone: '85988887777', clientEmail: 'outro@exemplo.com' }, contact), false);
  assert.equal(contractMatchesContact({ contactId: null }, contact), false);
});

// ─── Fila ────────────────────────────────────────────────────────────────────

const contract = (over: Partial<QueueContract>): QueueContract => ({
  id: 'c', clientName: 'Cliente', clientEmail: null, clientPhone: '85989011558',
  contactId: 'ct', contactName: 'Contato', contactPhone: '+5585989011558', contactEmail: null,
  asaasCustomerId: 'cus', serviceType: 'SOCIAL_MEDIA', monthlyValue: 1000, status: 'ACTIVE',
  startsAt: '2026-01-01', endsAt: null, billingPaused: false, billingPauseReason: null,
  inactiveAt: null, inactiveReason: null, cancelledAt: null, cancellationReason: null,
  ...over,
});
const entry = (over: Partial<QueueEntry>): QueueEntry => ({
  id: 'e', contractId: 'c', asaasPaymentId: `pay-${over.id ?? 'e'}`, asaasCustomerId: 'cus',
  invoiceUrl: 'https://exemplo/fatura', billingType: 'PIX', paymentMethod: 'PIX',
  description: 'Mensalidade', value: 1000, status: 'PENDING', dueDate: '2026-12-20',
  paidAt: null, clientName: 'Cliente', ...over,
});
const notice = (over: Partial<QueueNotice>): QueueNotice => ({
  id: 'n', clientKey: 'asaas:cus', stage: 'DUE', status: 'PENDING_APPROVAL',
  scheduledFor: '2026-12-21T12:00:00Z', dueDate: '2026-12-20', amount: 1000,
  entryIds: ['e'], contractIds: ['c'], templateName: 'financeiro_vencimento_fim_semana',
  messagePreview: '*Financeiro*:\nOi, Contato', recipientName: 'Contato', phone: '+5585989011558',
  approvedAt: null, sentAt: null, repliedAt: null, pausedReason: null, conversationId: null,
  lastError: null, createdAt: '2026-12-21T12:00:00Z', ...over,
});

function fixture() {
  const contracts = [
    contract({ id: 'c-lojaDois', clientName: 'Loja Dois Minha', asaasCustomerId: 'cus-lojaDois', monthlyValue: 2562.2 }),
    contract({ id: 'c-loja-exemplo', clientName: 'Loja Exemplo', asaasCustomerId: 'cus-loja-exemplo', status: 'FINISHED', inactiveAt: '2026-11-15', inactiveReason: 'Saiu', monthlyValue: 1500 }),
    contract({ id: 'c-antiga', clientName: 'Antiga', asaasCustomerId: 'cus-antiga', status: 'FINISHED', inactiveAt: '2026-10-01', monthlyValue: 700 }),
    contract({ id: 'c-paga', clientName: 'Paga', asaasCustomerId: 'cus-paga', monthlyValue: 2000 }),
    contract({ id: 'c-semlanc', clientName: 'Sem Lançamento', asaasCustomerId: 'cus-semlanc', monthlyValue: 1800 }),
    contract({ id: 'c-semvinculo', clientName: 'Sem Vínculo', asaasCustomerId: null, contactId: null, contactName: null, contactPhone: null, clientPhone: '123', monthlyValue: 900 }),
    contract({ id: 'c-pausada', clientName: 'Pausada', asaasCustomerId: 'cus-pausada', billingPaused: true, billingPauseReason: 'Negociando', monthlyValue: 1100 }),
  ];
  const entries = [
    entry({ id: 'e-lojaDois-1', contractId: 'c-lojaDois', asaasCustomerId: 'cus-lojaDois', value: 800, clientName: 'Loja Dois Minha' }),
    entry({ id: 'e-lojaDois-2', contractId: 'c-lojaDois', asaasCustomerId: 'cus-lojaDois', value: 1762.2, clientName: 'Loja Dois Minha' }),
    entry({ id: 'e-loja-exemplo', contractId: 'c-loja-exemplo', asaasCustomerId: 'cus-loja-exemplo', value: 1500, dueDate: '2026-12-10', clientName: 'Loja Exemplo' }),
    entry({ id: 'e-paga', contractId: 'c-paga', asaasCustomerId: 'cus-paga', value: 2000, status: 'PAID', dueDate: '2026-12-15', paidAt: '2026-12-15', clientName: 'Paga' }),
    entry({ id: 'e-semvinculo', contractId: 'c-semvinculo', asaasPaymentId: null, asaasCustomerId: null, invoiceUrl: null, billingType: null, paymentMethod: null, value: 900, dueDate: '2026-12-18', clientName: 'Sem Vínculo' }),
    entry({ id: 'e-pausada', contractId: 'c-pausada', asaasCustomerId: 'cus-pausada', value: 1100, dueDate: '2026-12-19', clientName: 'Pausada' }),
  ];
  const notices = [
    notice({ id: 'n-lojaDois', clientKey: 'asaas:cus-lojaDois', amount: 2562.2, entryIds: ['e-lojaDois-1', 'e-lojaDois-2'], contractIds: ['c-lojaDois'] }),
    notice({ id: 'n-pausada', clientKey: 'asaas:cus-pausada', amount: 1100, entryIds: ['e-pausada'], contractIds: ['c-pausada'], dueDate: '2026-12-19' }),
  ];
  return { contracts, entries, notices };
}

test('fila: cards reconciliados, seções e inativo fora do contratado', () => {
  const { contracts, entries, notices } = fixture();
  const queue = buildQueue({
    month: '2026-12', today: '2026-12-22', now: new Date('2026-12-22T15:00:00Z'),
    statusFilter: 'active', contracts, entries, notices,
  });

  assert.equal(queue.mode, 'APPROVAL');
  assert.equal(queue.autoSend, false);
  assert.equal(queue.templates.length, 4);
  // Contratado só de ativos: 2562,20 + 2000 + 1800 + 900 + 1100 (Loja Exemplo e Antiga fora)
  assert.equal(queue.cards.contracted, 8362.2);
  assert.equal(queue.cards.billedAsaas, 2562.2 + 2000 + 1100);
  assert.equal(queue.cards.received, 2000);
  assert.equal(queue.cards.receivedPix, 2000);
  assert.equal(queue.cards.receivedCash, 0);
  assert.equal(queue.cards.openOverdue, 2562.2 + 1100); // inativa e manual divergente fora
  assert.equal(queue.cards.openUpcoming, 0);
  assert.equal(queue.cards.unlaunchedCount, 2); // sem lançamento + manual divergente não cobre o mês
  assert.equal(queue.cards.unlaunchedValue, 1800 + 900);
  assert.equal(queue.cards.inactiveOpenCount, 1);
  assert.equal(queue.cards.inactiveOpenValue, 1500);

  assert.deepEqual(queue.sections.actionToday, ['asaas:cus-lojaDois']); // manual vencido sem Asaas é divergência, não cobrança de hoje
  assert.deepEqual(queue.sections.unlaunched.sort(), ['asaas:cus-semlanc', 'name:sem vinculo']);
  assert.ok(queue.sections.missing.includes('name:sem vinculo'));
  assert.deepEqual(queue.sections.inactiveExceptions, ['asaas:cus-loja-exemplo']);
  assert.deepEqual(queue.sections.paid, ['asaas:cus-paga']);
  // Filtro active: exceção inativa aparece, inativa sem cobrança aberta não
  assert.ok(queue.clients.some((c) => c.key === 'asaas:cus-loja-exemplo'));
  assert.ok(!queue.clients.some((c) => c.key === 'asaas:cus-antiga'));
  assert.deepEqual(queue.sections.inactive, ['asaas:cus-loja-exemplo']);

  const lojaDois = queue.clients.find((c) => c.key === 'asaas:cus-lojaDois')!;
  assert.equal(lojaDois.nextAction?.kind, 'APPROVE_NOTICE');
  assert.equal(lojaDois.entries[0].dueDate, '2026-12-20');
  assert.equal(lojaDois.totals.overdue, 2562.2);
  assert.equal(lojaDois.lastNotice?.id, 'n-lojaDois');

  const pausada = queue.clients.find((c) => c.key === 'asaas:cus-pausada')!;
  assert.equal(pausada.billingPaused, true);
  assert.equal(pausada.nextAction?.kind, 'PAUSED'); // pausada fora da ação de hoje
  assert.ok(!queue.sections.actionToday.includes('asaas:cus-pausada'));

  const lojaExemplo = queue.clients.find((c) => c.key === 'asaas:cus-loja-exemplo')!;
  assert.equal(lojaExemplo.active, false);
  assert.equal(lojaExemplo.nextAction?.kind, 'INACTIVE_EXCEPTION');
  assert.equal(lojaExemplo.totals.contracted, 0);
});

test('fila: filtro inactive e mês anterior à inativação conta no histórico', () => {
  const { contracts, entries, notices } = fixture();
  const inactive = buildQueue({
    month: '2026-12', today: '2026-12-22', now: new Date('2026-12-22T15:00:00Z'),
    statusFilter: 'inactive', contracts, entries, notices,
  });
  assert.deepEqual(inactive.clients.map((c) => c.key).sort(), ['asaas:cus-antiga', 'asaas:cus-loja-exemplo']);
  assert.deepEqual(inactive.sections.inactive.sort(), ['asaas:cus-antiga', 'asaas:cus-loja-exemplo']);

  const november = buildQueue({
    month: '2026-11', today: '2026-12-22', now: new Date('2026-12-22T15:00:00Z'),
    statusFilter: 'all', contracts, entries: [], notices: [],
  });
  // Novembro: Loja Exemplo ainda contava (inativou dia 15), Antiga não (inativou em outubro)
  assert.equal(november.cards.contracted, 8362.2 + 1500);
});

test('fila: inconsistências de cadastro, contrato e cobrança (nomes fictícios)', () => {
  const contracts = [
    // Contrato ativo a lançar, sem cadastro localizado
    contract({ id: 'c-orfa', clientName: 'Loja Exemplo', asaasCustomerId: 'cus-orfa', contactId: null, contactName: null, contactPhone: null, clientPhone: '85977776666', monthlyValue: 1000 }),
    // Encerrou no mês e pagou no mês
    contract({ id: 'c-encerrou', clientName: 'Encerrou Exemplo', asaasCustomerId: 'cus-encerrou', status: 'FINISHED', inactiveAt: '2026-12-05', inactiveReason: 'Encerrou', monthlyValue: 1200 }),
    // Inativa desde outubro, pagou em dezembro
    contract({ id: 'c-inativa-paga', clientName: 'Inativa Paga Exemplo', asaasCustomerId: 'cus-inativa-paga', status: 'FINISHED', inactiveAt: '2026-10-01', monthlyValue: 600 }),
    // Ativa sem cobrança no mês anterior e no atual
    contract({ id: 'c-sem-cobranca', clientName: 'Sem Cobrança Exemplo', asaasCustomerId: 'cus-sem-cobranca', monthlyValue: 1400 }),
    // Ativa com cobrança no mês anterior, sem no atual
    contract({ id: 'c-so-anterior', clientName: 'Só Anterior Exemplo', asaasCustomerId: 'cus-so-anterior', monthlyValue: 800 }),
    // Telefone incompleto
    contract({ id: 'c-fone', clientName: 'Fone Exemplo', asaasCustomerId: 'cus-fone', contactPhone: '859999', clientPhone: '859999', monthlyValue: 500 }),
  ];
  const entries = [
    entry({ id: 'e-orfa', contractId: 'c-orfa', asaasCustomerId: 'cus-orfa', value: 1000, clientName: 'Loja Exemplo' }),
    entry({ id: 'e-encerrou', contractId: 'c-encerrou', asaasCustomerId: 'cus-encerrou', value: 1200, status: 'PAID', dueDate: '2026-12-10', paidAt: '2026-12-10', clientName: 'Encerrou Exemplo' }),
    entry({ id: 'e-inativa-paga', contractId: 'c-inativa-paga', asaasCustomerId: 'cus-inativa-paga', value: 600, status: 'PAID', dueDate: '2026-12-12', paidAt: '2026-12-12', clientName: 'Inativa Paga Exemplo' }),
    entry({ id: 'e-anterior', contractId: 'c-so-anterior', asaasCustomerId: 'cus-so-anterior', value: 800, status: 'PAID', dueDate: '2026-11-15', paidAt: '2026-11-15', clientName: 'Só Anterior Exemplo' }),
    entry({ id: 'e-fone', contractId: 'c-fone', asaasCustomerId: 'cus-fone', value: 500, clientName: 'Fone Exemplo' }),
    // Cobrança do Asaas sem contrato, contato novo com telefone incompleto
    entry({ id: 'asaas:pay-novo', contractId: null, asaasPaymentId: 'pay-novo', asaasCustomerId: 'cus-novo', value: 297, dueDate: '2026-12-18', clientName: 'Novo Contato Exemplo' }),
  ];
  const profiles = [
    { id: 'p-nova', contactId: 'ct-nova', clientStatus: 'ACTIVE', name: 'Responsável Nova', brand: 'Marca Nova Exemplo', legalName: null, email: null, phone: '85966665555' },
  ];
  const contacts = [
    { id: 'ct-cadastro', name: 'Cliente Cadastro Exemplo', phone: '85955554444', email: null, type: 'CLIENT' },
    { id: 'ct-novo', name: 'Novo Contato Exemplo', phone: '8598888', email: null, type: 'LEAD' },
  ];

  const queue = buildQueue({
    month: '2026-12', today: '2026-12-22', now: new Date('2026-12-22T15:00:00Z'),
    statusFilter: 'active', contracts, entries, notices: [], profiles, contacts,
  });
  const kindsOf = (key: string) =>
    queue.clients.find((c) => c.key === key)?.inconsistencies.map((i) => i.kind) ?? null;

  assert.deepEqual(kindsOf('asaas:cus-orfa'), ['CONTRACT_WITHOUT_CLIENT', 'CONTRACT_MISSING_DATES']);
  assert.deepEqual(kindsOf('asaas:cus-encerrou'), ['INACTIVE_PAID_IN_MONTH']);
  assert.deepEqual(kindsOf('asaas:cus-inativa-paga'), ['INACTIVE_PAID_IN_MONTH']);
  assert.deepEqual(kindsOf('asaas:cus-sem-cobranca'), ['ACTIVE_WITHOUT_CHARGE', 'CONTRACT_MISSING_DATES']);
  assert.deepEqual(kindsOf('asaas:cus-so-anterior'), ['ACTIVE_WITHOUT_CHARGE', 'CONTRACT_MISSING_DATES']);
  assert.ok(kindsOf('asaas:cus-fone')?.includes('INVALID_PHONE'));
  assert.deepEqual(kindsOf('contact:ct-nova'), ['ACTIVE_CLIENT_WITHOUT_CONTRACT']);
  assert.deepEqual(kindsOf('contact:ct-cadastro'), ['ACTIVE_CLIENT_WITHOUT_CONTRACT']);
  assert.deepEqual(kindsOf('asaas:cus-novo')?.sort(), ['ASAAS_CHARGE_WITHOUT_CONTRACT', 'INVALID_PHONE']);

  // Encerrado no mês: receita preservada, fora do contratado atual, seção de pagos
  const encerrou = queue.clients.find((c) => c.key === 'asaas:cus-encerrou')!;
  assert.equal(encerrou.inconsistencies[0].label, 'Encerrado no mês');
  assert.equal(encerrou.active, false);
  assert.ok(queue.sections.paid.includes('asaas:cus-encerrou'));
  assert.ok(queue.sections.paid.includes('asaas:cus-inativa-paga'));
  assert.equal(queue.cards.received, 1800); // 1200 + 600, receita não some
  assert.equal(queue.cards.contracted, 1000 + 1400 + 800 + 500); // inativas e sem contrato fora

  // Cliente ativo sem contrato: grupo próprio, fora da régua, próxima ação é cadastrar
  const nova = queue.clients.find((c) => c.key === 'contact:ct-nova')!;
  assert.equal(nova.active, true);
  assert.equal(nova.contracts.length, 0);
  assert.equal(nova.totals.contracted, 0);
  assert.equal(nova.nextAction?.kind, 'CREATE_CONTRACT');
  assert.ok(!queue.sections.actionToday.includes('contact:ct-nova'));

  // Sem cobrança nos dois meses x só no atual; pago do mês anterior não aparece na lista
  const semCobranca = queue.clients.find((c) => c.key === 'asaas:cus-sem-cobranca')!;
  assert.match(semCobranca.inconsistencies[0].detail, /mês anterior e no atual/);
  const soAnterior = queue.clients.find((c) => c.key === 'asaas:cus-so-anterior')!;
  assert.doesNotMatch(soAnterior.inconsistencies[0].detail, /mês anterior e no atual/);
  assert.equal(soAnterior.entries.length, 0);

  // Cobrança órfã: não é cliente inativo, aparece nas inconsistências mesmo no filtro active
  const novo = queue.clients.find((c) => c.key === 'asaas:cus-novo')!;
  assert.equal(novo.active, false);
  assert.equal(novo.phone, '8598888');
  assert.equal(novo.nextAction?.kind, 'FIX_LINK');
  assert.ok(!queue.sections.inactive.includes('asaas:cus-novo'));
  assert.ok(queue.sections.inconsistencies.includes('asaas:cus-novo'));
  assert.ok(queue.cards.inconsistencyCount >= queue.sections.inconsistencies.length); // total de inconsistências, não de clientes
  assert.ok(queue.cards.inconsistencyCount >= 9);
});

test('fila: vencido Asaas ativo em ação hoje; manual sem Asaas vira divergência', () => {
  const contracts = [
    // Vencida, vinculada, mas telefone do contrato inválido e válido só no cadastro
    contract({ id: 'c-flora', clientName: 'Flora Exemplo', asaasCustomerId: 'cus-flora', contactPhone: null, clientPhone: '123', monthlyValue: 2562.2 }),
    // Vencida sem vínculo Asaas
    contract({ id: 'c-semv', clientName: 'Sem Vínculo Exemplo', asaasCustomerId: null, contactId: null, contactName: null, contactPhone: null, monthlyValue: 2500 }),
    // Vencida pausada de propósito: fora da ação de hoje
    contract({ id: 'c-paus', clientName: 'Pausada Exemplo', asaasCustomerId: 'cus-paus', billingPaused: true, monthlyValue: 900 }),
  ];
  const entries = [
    entry({ id: 'e-flora-1', contractId: 'c-flora', asaasCustomerId: 'cus-flora', value: 800, clientName: 'Flora Exemplo' }),
    entry({ id: 'e-flora-2', contractId: 'c-flora', asaasCustomerId: 'cus-flora', value: 1762.2, clientName: 'Flora Exemplo' }),
    entry({ id: 'e-semv', contractId: 'c-semv', asaasPaymentId: null, asaasCustomerId: null, invoiceUrl: null, value: 2500, clientName: 'Sem Vínculo Exemplo' }),
    entry({ id: 'e-paus', contractId: 'c-paus', asaasCustomerId: 'cus-paus', value: 900, clientName: 'Pausada Exemplo' }),
    // Sinal vencido de cadastro ativo ainda sem contrato
    entry({ id: 'e-sinal', contractId: null, asaasPaymentId: 'pay-sinal', asaasCustomerId: 'cus-sinal', value: 704, dueDate: '2026-12-18', clientName: 'Marca Nova Exemplo' }),
  ];
  const profiles = [
    { id: 'p-flora', contactId: 'ct-flora', clientStatus: 'ACTIVE', name: 'Contato Flora', brand: 'Flora Exemplo', legalName: null, email: null, phone: '85977776666' },
    { id: 'p-sinal', contactId: 'ct-sinal', clientStatus: 'ACTIVE', name: 'Responsável Sinal', brand: 'Marca Nova Exemplo', legalName: null, email: null, phone: '85966665555' },
  ];
  const queue = buildQueue({
    month: '2026-12', today: '2026-12-21', now: new Date('2026-12-21T15:00:00Z'),
    statusFilter: 'active', contracts, entries, notices: [], profiles,
  });
  assert.ok(queue.sections.actionToday.includes('asaas:cus-flora'));
  assert.ok(!queue.sections.actionToday.includes('name:sem vinculo exemplo'));
  assert.ok(queue.sections.actionToday.includes(queue.clients.find((c) => c.contactId === 'ct-sinal')!.key));
  assert.ok(!queue.sections.actionToday.includes('asaas:cus-paus'));
  const flora = queue.clients.find((c) => c.key === 'asaas:cus-flora')!;
  assert.equal(flora.totals.overdue, 2562.2);
  assert.ok(flora.nextAction, 'vencida nunca fica sem ação sugerida');
  const semv = queue.clients.find((c) => c.key === 'name:sem vinculo exemplo')!;
  assert.equal(semv.urgency, 'MISSING');
  assert.match(semv.nextAction!.label, /Divergência CRM x Asaas/);
  assert.ok(semv.inconsistencies.some((i) => i.kind === 'ASAAS_DIVERGENCE'));
  assert.equal(semv.totals.overdue, 0);
});

test('fila: resíduo antigo separado do mês, sem lançamento por contrato, sem data e contagem visível', () => {
  const contracts = [
    // Dezembro a vencer + resíduo de maio: cabeçalho usa dezembro
    contract({ id: 'c-bruna', clientName: 'Santa Exemplo', asaasCustomerId: 'cus-santa', monthlyValue: 2450, renewalAt: '2027-06-01', nextAdjustmentAt: '2027-06-01' }),
    // Dois contratos sem cobrança no mês: card conta os dois
    contract({ id: 'c-be1', clientName: 'Be Exemplo', asaasCustomerId: null, contactId: null, contactName: null, contactPhone: null, monthlyValue: 1750, endsAt: '2026-11-30' }),
    contract({ id: 'c-be2', clientName: 'Be Exemplo', asaasCustomerId: null, contactId: null, contactName: null, contactPhone: null, serviceType: 'OTHER', monthlyValue: 1050 }),
    // Contrato sem cadastro x cadastro ativo sem contrato, nome parecido
    contract({ id: 'c-eloah', clientName: 'ELOAH FEMININA EXEMPLO', asaasCustomerId: 'cus-eloah', contactId: null, contactName: null, contactPhone: null, monthlyValue: 3000, renewalAt: '2027-06-01', nextAdjustmentAt: '2027-06-01' }),
  ];
  const entries = [
    entry({ id: 'e-santa-dez', contractId: 'c-bruna', asaasCustomerId: 'cus-santa', value: 2450, dueDate: '2026-12-24', clientName: 'Santa Exemplo' }),
    entry({ id: 'e-santa-mai', contractId: 'c-bruna', asaasCustomerId: 'cus-santa', value: 1650, dueDate: '2026-05-25', clientName: 'Santa Exemplo' }),
    entry({ id: 'e-eloah', contractId: 'c-eloah', asaasCustomerId: 'cus-eloah', value: 3000, dueDate: '2026-12-05', status: 'PAID', paidAt: '2026-12-05', clientName: 'ELOAH FEMININA EXEMPLO' }),
  ];
  const profiles = [
    { id: 'p-eloah', contactId: 'ct-eloah', clientStatus: 'ACTIVE', name: 'Responsável Eloah', brand: 'Eloah moda', legalName: null, email: null, phone: '85955554444' },
  ];
  const queue = buildQueue({
    month: '2026-12', today: '2026-12-21', now: new Date('2026-12-21T15:00:00Z'),
    statusFilter: 'active', contracts, entries, notices: [], profiles,
  });

  const santa = queue.clients.find((c) => c.key === 'asaas:cus-santa')!;
  assert.equal(santa.totals.openMonth, 2450);
  assert.equal(santa.totals.openOld, 1650);
  assert.equal(santa.totals.monthDue, '2026-12-24');
  assert.equal(santa.totals.oldDue, '2026-05-25');
  assert.equal(santa.totals.open, 4100); // total preservado, só separado na exibição

  assert.equal(queue.cards.unlaunchedCount, 2);
  assert.equal(queue.cards.unlaunchedValue, 2800);

  const be = queue.clients.find((c) => c.clientName === 'Be Exemplo')!;
  assert.ok(be.inconsistencies.some((i) => i.kind === 'CONTRACT_MISSING_DATES'));
  assert.equal(be.inconsistencies.filter((i) => i.kind === 'CONTRACT_MISSING_DATES').length, 1);
  assert.ok(!santa.inconsistencies.some((i) => i.kind === 'CONTRACT_MISSING_DATES'));

  // Contagem do cabeçalho = flags visíveis deduplicadas da lista devolvida
  const visible = queue.clients.reduce((s, c) => s + c.inconsistencies.length, 0);
  assert.equal(queue.cards.inconsistencyCount, visible);
  assert.equal((queue.cards as any).inconsistencyClientCount, queue.clients.filter((c) => c.inconsistencies.length).length);

  // Vínculo assistido: sugere o cadastro parecido, sem vincular sozinho
  const eloah = queue.clients.find((c) => c.key === 'asaas:cus-eloah')!;
  assert.equal(eloah.contracts[0].contactId, null);
  assert.deepEqual(eloah.linkCandidates.map((x) => x.contactId), ['ct-eloah']);
});


test('cancelar lançamento velho: só manual pendente, Asaas bloqueado, histórico com motivo', () => {
  assert.equal(manualEntryCancellationBlock({ status: 'PENDING', asaasPaymentId: null }), null);
  assert.equal(manualEntryCancellationBlock({ status: 'OVERDUE', asaasPaymentId: null }), null);
  assert.match(manualEntryCancellationBlock({ status: 'PENDING', asaasPaymentId: 'pay-1' })!, /Remova a cobrança no Asaas, sem notificar/);
  assert.match(manualEntryCancellationBlock({ status: 'PAID', asaasPaymentId: null })!, /já recebido/);
  assert.match(manualEntryCancellationBlock({ status: 'CANCELLED', asaasPaymentId: null })!, /já está cancelado/);
  assert.equal(
    cancelledEntryDescription('Mensalidade', 'Lançamento velho cancelado', '2026-12-21'),
    'Mensalidade [Cancelado em 21/12/2026: Lançamento velho cancelado]',
  );
});

test('fila: lançamento cancelado fica no histórico e sai de aberto, vencido e ação', () => {
  const contracts = [
    contract({ id: 'c-bruna', clientName: 'Santa Exemplo', asaasCustomerId: 'cus-santa', monthlyValue: 2450, dueDay: 24, renewalAt: '2027-06-01', nextAdjustmentAt: '2027-06-01' }),
    contract({ id: 'c-mandi', clientName: 'Mandi Exemplo', asaasCustomerId: null, contactId: null, contactName: null, contactPhone: null, status: 'FINISHED', inactiveAt: '2026-06-01', monthlyValue: 2500 }),
  ];
  const entries = [
    entry({ id: 'e-dez', contractId: 'c-bruna', asaasCustomerId: 'cus-santa', value: 2450, dueDate: '2026-12-24', clientName: 'Santa Exemplo' }),
    entry({ id: 'e-mai-cancelada', contractId: 'c-bruna', asaasPaymentId: null, asaasCustomerId: null, invoiceUrl: null, billingType: null, paymentMethod: null, value: 1650, dueDate: '2026-05-25', status: 'CANCELLED', description: 'Mensalidade [Cancelado em 21/12/2026: Lançamento velho cancelado]', clientName: 'Santa Exemplo' }),
    entry({ id: 'e-mandi-cancelada', contractId: 'c-mandi', asaasPaymentId: null, asaasCustomerId: null, invoiceUrl: null, billingType: null, paymentMethod: null, value: 2500, dueDate: '2026-05-30', status: 'CANCELLED', clientName: 'Mandi Exemplo' }),
  ];
  const queue = buildQueue({
    month: '2026-12', today: '2026-12-21', now: new Date('2026-12-21T15:00:00Z'),
    statusFilter: 'all', contracts, entries, notices: [],
  });
  const santa = queue.clients.find((c) => c.key === 'asaas:cus-santa')!;
  assert.equal(santa.totals.open, 2450);
  assert.equal(santa.totals.openOld, 0);
  assert.equal(santa.totals.overdue, 0);
  assert.ok(santa.entries.some((e) => e.id === 'e-mai-cancelada' && e.status === 'CANCELLED'));
  assert.notEqual(santa.urgency, 'OVERDUE'); // ação de hoje só pelo aviso leve de 24/12, não pelo resíduo cancelado
  assert.equal(queue.cards.openOverdue, 0);
  assert.equal(queue.cards.inactiveOpenValue, 0);
});

test('fila: segundo contrato vincula no mesmo cadastro e Pelle duplicada lê inativa', () => {
  const contracts = [
    contract({ id: 'c-eloah-redes', clientName: 'ELOAH EXEMPLO', contactId: 'ct-eloah', contactName: 'Responsável Eloah', asaasCustomerId: 'cus-eloah', monthlyValue: 2000, renewalAt: '2027-06-01', nextAdjustmentAt: '2027-06-01' }),
    contract({ id: 'c-eloah-anuncios', clientName: 'ELOAH EXEMPLO', contactId: null, contactName: null, contactPhone: null, asaasCustomerId: 'cus-eloah-2', serviceType: 'PAID_TRAFFIC', monthlyValue: 1000, renewalAt: '2027-06-01', nextAdjustmentAt: '2027-06-01' }),
    contract({ id: 'c-pelle', clientName: 'Pelle Exemplo', contactId: 'ct-pelle', contactName: 'Pelle Exemplo', asaasCustomerId: 'cus-pelle', status: 'CANCELLED', cancelledAt: '2026-12-21', cancellationReason: 'Encerramento confirmado', monthlyValue: 2500 }),
  ];
  const profiles = [
    { id: 'p-eloah', contactId: 'ct-eloah', clientStatus: 'ACTIVE', name: 'Responsável Eloah', brand: 'Eloah moda', legalName: null, email: null, phone: '85955554444' },
    { id: 'p-pelle', contactId: 'ct-pelle', clientStatus: 'ACTIVE', name: 'Pelle Exemplo', brand: 'Pelle Exemplo', legalName: null, email: null, phone: '123' },
  ];
  const queue = buildQueue({
    month: '2026-12', today: '2026-12-21', now: new Date('2026-12-21T15:00:00Z'),
    statusFilter: 'all', contracts, entries: [], notices: [], profiles,
  });
  const anuncios = queue.clients.find((c) => c.contracts.some((ct) => ct.id === 'c-eloah-anuncios'))!;
  assert.ok(anuncios.linkCandidates.some((x) => x.contactId === 'ct-eloah'), 'cadastro com G. Redes segue candidato para G. Anúncios');
  assert.equal(anuncios.contracts.find((ct) => ct.id === 'c-eloah-anuncios')!.contactId, null, 'nada vincula sozinho');

  const pelle = queue.clients.find((c) => c.contracts.some((ct) => ct.id === 'c-pelle'))!;
  assert.equal(pelle.active, false);
  assert.equal(pelle.profileId, 'p-pelle');
  assert.equal(pelle.profileStatus, 'ACTIVE');
  assert.ok(pelle.inconsistencies.some((i) => i.kind === 'PROFILE_ACTIVE_CONTRACT_INACTIVE'));
  assert.ok(!pelle.inconsistencies.some((i) => i.kind === 'ACTIVE_CLIENT_WITHOUT_CONTRACT'));
});

test('fila: divergência CRM x Asaas prioriza Asaas e não cobra manual duplicado ou pago', () => {
  const contracts = [
    contract({ id: 'c-flora-biquini', clientName: 'Flora Biquini Exemplo', asaasCustomerId: null, contactId: null, contactName: null, contactPhone: null, monthlyValue: 1300 }),
    contract({ id: 'c-kyrefh-redes', clientName: 'Galeria Exemplo', asaasCustomerId: 'cus-kyrefh', monthlyValue: 1800, dueDay: 31 }),
    contract({ id: 'c-kyrefh-anuncios', clientName: 'Galeria Exemplo', asaasCustomerId: 'cus-kyrefh', serviceType: 'PAID_TRAFFIC', monthlyValue: 1200, dueDay: 5 }),
    contract({ id: 'c-allit', clientName: 'Allit Exemplo', asaasCustomerId: 'cus-allit', monthlyValue: 2000 }),
    contract({ id: 'c-santa', clientName: 'Santa Exemplo', asaasCustomerId: 'cus-santa', monthlyValue: 2450, dueDay: 24 }),
    contract({ id: 'c-fav', clientName: 'Fav Exemplo', asaasCustomerId: 'cus-fav', monthlyValue: 1000 }),
    contract({ id: 'c-joseni', clientName: 'Joseni Exemplo', asaasCustomerId: 'cus-joseni', status: 'FINISHED', inactiveAt: '2026-09-30', monthlyValue: 3083.85 }),
  ];
  const manual = (over: Partial<QueueEntry>) =>
    entry({ asaasPaymentId: null, invoiceUrl: null, billingType: null, paymentMethod: null, ...over });
  const entries = [
    manual({ id: 'm-flora', contractId: 'c-flora-biquini', asaasCustomerId: null, value: 1300, dueDate: '2026-12-18', clientName: 'Flora Biquini Exemplo' }),
    manual({ id: 'm-kyrefh-1', contractId: 'c-kyrefh-redes', asaasCustomerId: 'cus-kyrefh', value: 1800, dueDate: '2026-12-15', clientName: 'Galeria Exemplo' }),
    manual({ id: 'm-kyrefh-2', contractId: 'c-kyrefh-anuncios', asaasCustomerId: 'cus-kyrefh', value: 1800, dueDate: '2026-12-17', clientName: 'Galeria Exemplo' }),
    entry({ id: 'a-kyrefh-dez', contractId: 'c-kyrefh-redes', asaasCustomerId: 'cus-kyrefh', value: 1800, dueDate: '2026-12-31', clientName: 'Galeria Exemplo' }),
    entry({ id: 'a-kyrefh-jan', contractId: 'c-kyrefh-anuncios', asaasCustomerId: 'cus-kyrefh', value: 1200, dueDate: '2027-01-05', clientName: 'Galeria Exemplo' }),
    manual({ id: 'm-allit', contractId: 'c-allit', asaasCustomerId: 'cus-allit', value: 1500, dueDate: '2026-12-20', clientName: 'Allit Exemplo' }),
    entry({ id: 'a-allit', contractId: 'c-allit', asaasCustomerId: 'cus-allit', value: 2000, dueDate: '2026-12-20', clientName: 'Allit Exemplo' }),
    entry({ id: 'a-santa', contractId: 'c-santa', asaasCustomerId: 'cus-santa', value: 2450, dueDate: '2026-12-24', clientName: 'Santa Exemplo' }),
    manual({ id: 'm-fav', contractId: 'c-fav', asaasCustomerId: 'cus-fav', value: 2200, dueDate: '2026-12-20', clientName: 'Fav Exemplo' }),
    entry({ id: 'a-fav', contractId: 'c-fav', asaasCustomerId: 'cus-fav', value: 1000, status: 'PAID', dueDate: '2026-12-15', paidAt: '2026-12-15', clientName: 'Fav Exemplo' }),
    manual({ id: 'm-joseni-1', contractId: 'c-joseni', asaasCustomerId: 'cus-joseni', value: 1000, dueDate: '2026-12-10', clientName: 'Joseni Exemplo' }),
    manual({ id: 'm-joseni-2', contractId: 'c-joseni', asaasCustomerId: 'cus-joseni', value: 1766.2, dueDate: '2026-12-13', clientName: 'Joseni Exemplo' }),
    entry({ id: 'a-joseni-parcela', contractId: 'c-joseni', asaasCustomerId: 'cus-joseni', value: 600, status: 'PAID', dueDate: '2026-12-30', paidAt: '2026-09-29', billingType: 'CREDIT_CARD', paymentMethod: 'CREDIT_CARD', clientName: 'Joseni Exemplo' }),
  ];
  const queue = buildQueue({
    month: '2026-12', today: '2026-12-21', now: new Date('2026-12-21T15:00:00Z'),
    statusFilter: 'active', contracts, entries, notices: [],
  });
  const byName = (name: string) => queue.clients.find((c) => c.clientName === name)!;

  const flora = byName('Flora Biquini Exemplo');
  assert.ok(!queue.sections.actionToday.includes(flora.key));
  assert.ok(queue.sections.missing.includes(flora.key));
  assert.ok(flora.inconsistencies.some((i) => i.kind === 'ASAAS_DIVERGENCE'));
  assert.equal(flora.totals.open, 0);

  const kyrefh = byName('Galeria Exemplo');
  assert.ok(!queue.sections.actionToday.includes(kyrefh.key));
  assert.equal(kyrefh.totals.open, 1800); // só Asaas 31/12; janeiro fora do mês e manuais fora
  assert.equal(kyrefh.totals.overdue, 0);
  assert.ok(kyrefh.inconsistencies.some((i) => i.kind === 'ASAAS_DIVERGENCE'));

  const allit = byName('Allit Exemplo');
  assert.ok(queue.sections.actionToday.includes(allit.key));
  assert.equal(allit.totals.open, 2000); // valor do Asaas, sem somar manual de 1500
  assert.ok(allit.entries.find((e) => e.id === 'm-allit')?.divergent);

  const santa = byName('Santa Exemplo');
  assert.ok(queue.sections.actionToday.includes(santa.key)); // aviso leve devido
  assert.equal(santa.totals.open, 2450);
  assert.ok(!santa.inconsistencies.some((i) => i.kind === 'ASAAS_DIVERGENCE'));

  const fav = byName('Fav Exemplo');
  assert.ok(!queue.sections.actionToday.includes(fav.key));
  assert.ok(queue.sections.paid.includes(fav.key));
  assert.equal(fav.totals.open, 0);

  const joseni = byName('Joseni Exemplo');
  assert.ok(!queue.sections.inactiveExceptions.includes(joseni.key));
  assert.ok(queue.sections.inconsistencies.includes(joseni.key));
  assert.equal(joseni.totals.open, 0); // parcelamento pago preservado, manual antigo fora

  assert.equal(queue.cards.openOverdue, 2000);
  assert.equal(queue.cards.openUpcoming, 1800 + 2450);
  assert.equal(queue.cards.inactiveOpenValue, 0);
});

test('telefone: nono dígito preservado, inserido uma vez e cadastro válido vence truncado', () => {
  assert.equal(normalizeBrPhone('+55 85 9 8765-5272'), '+5585987655272');
  assert.equal(normalizeBrPhone('85 8765-5272'), '+5585987655272');
  assert.equal(normalizeBrPhone('+558587655272'), '+5585987655272');
  assert.equal(normalizeBrPhone('85 4002-8922'), '+558540028922'); // fixo sem 9 inventado
  const contracts = [
    contract({ id: 'c-hiane', clientName: 'Marca Sinal Exemplo', contactPhone: '8587655272', clientPhone: '8587655272', asaasCustomerId: 'cus-sinal', monthlyValue: 704 }),
    contract({ id: 'c-truncado', clientName: 'Truncado Exemplo', contactPhone: '123', clientPhone: '123', asaasCustomerId: 'cus-truncado', monthlyValue: 500 }),
  ];
  const entries = [
    entry({ id: 'e-hiane', contractId: 'c-hiane', asaasCustomerId: 'cus-sinal', value: 704, dueDate: '2026-12-18', clientName: 'Marca Sinal Exemplo' }),
    entry({ id: 'e-truncado', contractId: 'c-truncado', asaasCustomerId: 'cus-truncado', value: 500, dueDate: '2026-12-20', clientName: 'Truncado Exemplo' }),
  ];
  const profiles = [
    { id: 'p-truncado', contactId: 'ct-truncado', clientStatus: 'ACTIVE', name: 'Contato Truncado', brand: 'Truncado Exemplo', legalName: null, email: null, phone: '+55 85 98765-4321' },
  ];
  const queue = buildQueue({ month: '2026-12', today: '2026-12-21', now: new Date('2026-12-21T15:00:00Z'), statusFilter: 'active', contracts, entries, notices: [], profiles });
  assert.equal(queue.clients.find((c) => c.key === 'asaas:cus-sinal')!.phone, '+5585987655272');
  const truncado = queue.clients.find((c) => c.key === 'asaas:cus-truncado')!;
  assert.equal(truncado.phone, '+5585987654321');
  assert.ok(!truncado.inconsistencies.some((i) => i.kind === 'INVALID_PHONE'));
});

test('totais: filtro, duplicidades e manual pago divergente reconciliam', () => {
  const contracts = [
    contract({ id: 'c1', clientName: 'Dois Serviços Exemplo', asaasCustomerId: 'cus-dois', monthlyValue: 2000, dueDay: 20 }),
    contract({ id: 'c2', clientName: 'Dois Serviços Exemplo', asaasCustomerId: 'cus-dois', serviceType: 'PAID_TRAFFIC', monthlyValue: 1000, dueDay: 20 }),
    contract({ id: 'c3', clientName: 'Sem Lançamento Exemplo', asaasCustomerId: 'cus-sem', monthlyValue: 700, dueDay: 20 }),
    contract({ id: 'c4', clientName: 'Inativa Exemplo', asaasCustomerId: 'cus-inativa', status: 'FINISHED', inactiveAt: '2026-10-01', monthlyValue: 5000 }),
  ];
  const entries = [
    entry({ id: 'a1', asaasPaymentId: 'pay-1', contractId: 'c1', asaasCustomerId: 'cus-dois', value: 2000, status: 'PAID', dueDate: '2026-12-20', paidAt: '2026-12-20', clientName: 'Dois Serviços Exemplo' }),
    entry({ id: 'a1-orfã', asaasPaymentId: 'pay-1', contractId: null, asaasCustomerId: 'cus-dois', value: 2000, status: 'PAID', dueDate: '2026-12-20', paidAt: '2026-12-20', clientName: 'Dois Serviços Exemplo' }),
    entry({ id: 'm1-pago', asaasPaymentId: null, contractId: 'c1', asaasCustomerId: 'cus-dois', value: 2000, status: 'PAID', dueDate: '2026-12-20', paidAt: '2026-12-20', clientName: 'Dois Serviços Exemplo' }),
    entry({ id: 'a2', asaasPaymentId: 'pay-2', contractId: 'c2', asaasCustomerId: 'cus-dois', value: 1000, dueDate: '2026-12-20', clientName: 'Dois Serviços Exemplo' }),
    entry({ id: 'a-inativa', asaasPaymentId: 'pay-inativa', contractId: 'c4', asaasCustomerId: 'cus-inativa', value: 5000, status: 'PAID', dueDate: '2026-12-10', paidAt: '2026-12-10', clientName: 'Inativa Exemplo' }),
  ];
  const active = buildQueue({ month: '2026-12', today: '2026-12-21', now: new Date('2026-12-21T15:00:00Z'), statusFilter: 'active', contracts, entries, notices: [] });
  assert.equal(active.cards.contracted, 3700);
  assert.equal(active.cards.received, 7000); // receita inativa preservada fora do contratado ativo
  assert.equal(active.cards.openOverdue, 1000);
  assert.equal(active.cards.unlaunchedValue, 700);
  assert.equal(active.cards.contracted, 2000 + active.cards.openOverdue + active.cards.openUpcoming + active.cards.unlaunchedValue);
  const inactive = buildQueue({ month: '2026-12', today: '2026-12-21', now: new Date('2026-12-21T15:00:00Z'), statusFilter: 'inactive', contracts, entries, notices: [] });
  assert.equal(inactive.cards.contracted, 0);
  assert.equal(inactive.cards.received, 5000);
});

test('recebido total do mês: Asaas + dinheiro uma vez só, sem mês anterior nem pendente', () => {
  const contracts = [
    contract({ id: 'c1', clientName: 'Asaas Exemplo', asaasCustomerId: 'cus-a' }),
    contract({ id: 'c2', clientName: 'Dinheiro Exemplo', asaasCustomerId: null }),
  ];
  const entries = [
    entry({ id: 'a1', asaasPaymentId: 'pay-a1', contractId: 'c1', asaasCustomerId: 'cus-a', value: 2000, status: 'PAID', dueDate: '2026-12-10', paidAt: '2026-12-10', clientName: 'Asaas Exemplo' }),
    // mesma cobrança repetida pela sincronização: conta uma vez
    entry({ id: 'a1-repetida', asaasPaymentId: 'pay-a1', contractId: null, asaasCustomerId: 'cus-a', value: 2000, status: 'PAID', dueDate: '2026-12-10', paidAt: '2026-12-10', clientName: 'Asaas Exemplo' }),
    // manual pago duplicando a cobrança Asaas do mesmo mês/valor: fora do recebido
    entry({ id: 'm-duplicado', asaasPaymentId: null, contractId: 'c1', asaasCustomerId: 'cus-a', value: 2000, status: 'PAID', dueDate: '2026-12-10', paidAt: '2026-12-10', paymentMethod: 'CASH', clientName: 'Asaas Exemplo' }),
    // dinheiro fora do Asaas: entra no total
    entry({ id: 'm-dinheiro', asaasPaymentId: null, contractId: 'c2', asaasCustomerId: null, value: 1500, status: 'PAID', dueDate: '2026-12-15', paidAt: '2026-12-15', paymentMethod: 'CASH', clientName: 'Dinheiro Exemplo' }),
    // mês anterior e pendente/vencido não entram no recebido
    entry({ id: 'a-nov', asaasPaymentId: 'pay-nov', contractId: 'c1', asaasCustomerId: 'cus-a', value: 900, status: 'PAID', dueDate: '2026-11-10', paidAt: '2026-11-10', clientName: 'Asaas Exemplo' }),
    entry({ id: 'a-pendente', asaasPaymentId: 'pay-pend', contractId: 'c1', asaasCustomerId: 'cus-a', value: 700, status: 'PENDING', dueDate: '2026-12-28', clientName: 'Asaas Exemplo' }),
    entry({ id: 'a-vencida', asaasPaymentId: 'pay-venc', contractId: 'c1', asaasCustomerId: 'cus-a', value: 500, status: 'OVERDUE', dueDate: '2026-12-20', clientName: 'Asaas Exemplo' }),
  ];
  const totals = monthFinancialTotals(entries, contracts, '2026-12', '2026-12-22');
  assert.equal(totals.received, 3500);
  assert.equal(totals.receivedCount, 2);
  assert.equal(totals.receivedPix, 2000);
  assert.equal(totals.receivedCash, 1500);
  assert.equal(totals.pending, 700);
  assert.equal(totals.overdue, 500);
});
