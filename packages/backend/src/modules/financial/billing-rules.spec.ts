// Teste das regras da fila do Financeiro com dados de exemplo: `npm run test:billing`
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import {
  BILLING_TEMPLATES,
  addMonthsYmd,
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
import { QueueContract, QueueEntry, QueueNotice, buildQueue } from './billing-queue';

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
  assert.equal(classifyLifecycle([{ status: 'FINISHED' }], 'ACTIVE'), 'ACTIVE_CLIENT');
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
  id: 'e', contractId: 'c', asaasPaymentId: 'pay', asaasCustomerId: 'cus',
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
  assert.equal(queue.cards.openOverdue, 2562.2 + 900 + 1100); // inativa não entra
  assert.equal(queue.cards.openUpcoming, 0);
  assert.equal(queue.cards.unlaunchedCount, 1);
  assert.equal(queue.cards.unlaunchedValue, 1800);
  assert.equal(queue.cards.inactiveOpenCount, 1);
  assert.equal(queue.cards.inactiveOpenValue, 1500);

  assert.deepEqual(queue.sections.actionToday, ['asaas:cus-lojaDois']);
  assert.deepEqual(queue.sections.unlaunched, ['asaas:cus-semlanc']);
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

  assert.deepEqual(kindsOf('asaas:cus-orfa'), ['CONTRACT_WITHOUT_CLIENT']);
  assert.deepEqual(kindsOf('asaas:cus-encerrou'), ['INACTIVE_PAID_IN_MONTH']);
  assert.deepEqual(kindsOf('asaas:cus-inativa-paga'), ['INACTIVE_PAID_IN_MONTH']);
  assert.deepEqual(kindsOf('asaas:cus-sem-cobranca'), ['ACTIVE_WITHOUT_CHARGE']);
  assert.deepEqual(kindsOf('asaas:cus-so-anterior'), ['ACTIVE_WITHOUT_CHARGE']);
  assert.ok(kindsOf('asaas:cus-fone')?.includes('INVALID_PHONE'));
  assert.deepEqual(kindsOf('contact:ct-nova'), ['ACTIVE_CLIENT_WITHOUT_CONTRACT']);
  assert.deepEqual(kindsOf('contact:ct-cadastro'), ['ACTIVE_CLIENT_WITHOUT_CONTRACT']);
  assert.deepEqual(kindsOf('name:novo contato exemplo')?.sort(), ['ASAAS_CHARGE_WITHOUT_CONTRACT', 'INVALID_PHONE']);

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
  const novo = queue.clients.find((c) => c.key === 'name:novo contato exemplo')!;
  assert.equal(novo.active, false);
  assert.equal(novo.phone, '8598888');
  assert.equal(novo.nextAction?.kind, 'FIX_LINK');
  assert.ok(!queue.sections.inactive.includes('name:novo contato exemplo'));
  assert.ok(queue.sections.inconsistencies.includes('name:novo contato exemplo'));
  assert.ok(queue.cards.inconsistencyCount >= queue.sections.inconsistencies.length); // total de inconsistências, não de clientes
  assert.ok(queue.cards.inconsistencyCount >= 9);
});
