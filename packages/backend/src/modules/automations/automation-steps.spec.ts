// Teste do "pular as perguntas e mandar o link": `npm run test:bots`
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { STEP_TYPES, meetingReply, bookingLinkStep, isFormPrefill, declinedReply, extractInstagramHandle, dueReminder, sanitizeSteps, waitPlan, waitReplyTarget, wantsBookingLink, looksLikeCandidate, originFromAnswer, extractPersonName, nameFromForm, fillVars, varsOf } from './automation-steps';

test('entende pedido do link', () => {
  for (const t of [
    'Pode me mandar o link', 'manda o link pfv', 'quero pular as perguntas', 'pula', 'prefiro agendar direto',
    'Quero agendar', 'vamos marcar uma reunião', 'quero escolher um horário', 'LINK',
  ]) assert.equal(wantsBookingLink(t), true, t);
});

test('não confunde resposta normal com pedido do link', () => {
  for (const t of [
    'Já estou vendendo', 'Estou começando', 'Instagram', 'pelo instagram e indicação, não investimos em tráfego',
    'a marca já está pronta', 'não temos horário fixo pra isso', 'não quero o link agora', 'sim', 'Ainda vou definir',
  ]) assert.equal(wantsBookingLink(t), false, t);
});

test('entende a recusa do lembrete', () => {
  for (const t of [
    'Agora não', 'agora nao', 'AGORA NÃO!', 'Agora não, obrigada', 'não', 'Não.', 'não, obrigada', 'Não obrigado',
    'não quero', 'Não tenho interesse', 'não tenho mais interesse', 'sem interesse', 'não é o momento', 'pare de me mandar mensagem',
  ]) assert.equal(declinedReply(t), true, t);
});

test('não confunde resposta normal com recusa', () => {
  for (const t of [
    'Já estou vendendo', 'Estou começando', 'sim', 'Quero sim', 'oi, tudo bem?', 'não sei', 'ainda não', 'ainda não vendo',
    'não vendo ainda', 'não entendi', 'tenho interesse sim', 'agora sim', '', '[documento]',
  ]) assert.equal(declinedReply(t), false, t);
});

test('reconhece candidatura (mensagens reais)', () => {
  for (const t of [
    'Anexo meu currículo e portfólios relevantes para conhecimento',
    'demonstrar meu interesse em possíveis oportunidades na área de design na empresa',
    'Olá, tudo bem? Boa tarde!\n\nVocês estão com alguma oportunidade de vaga aberta?',
    'gostaria de saber se possuem vaga de estágio em produção audiovisual',
    'precisa de algum cadastro pra trabalhar como modelo pra vocês?',
    'quero fazer parte da equipe', 'segue meu portfólio',
  ]) assert.equal(looksLikeCandidate('TEXT', t), true, t);
  for (const f of ['Curriculo.pdf', 'Fulana de Tal Curriculo 2026.2.pdf', ' CV Fulana de Tal .pdf', 'Portfolio_Fulana_Tal 2.pdf']) {
    assert.equal(looksLikeCandidate('DOCUMENT', f), true, f);
  }
});

test('não confunde lead com candidatura (mensagens reais)', () => {
  for (const t of [
    'Tenho uma loja de bolsas e estou procurando uma agência de marketing para cuidar do Instagram',
    'Estou com duas modelos vindo pra Fortaleza, seria uma ótima oportunidade para criar conteúdo',
    'Aqui você terá contato direto com nossa equipe',
    'Estou começando a trabalhar com produção de Stories para marcas',
    'gostaria de trabalhar com vocês na minha marca', 'quero ver o portfólio de vocês', 'minha marca está em estágio inicial',
    'tem vaga na agenda essa semana?', 'Já estou vendendo', 'Instagram', '',
  ]) assert.equal(looksLikeCandidate('TEXT', t), false, t);
  assert.equal(looksLikeCandidate('DOCUMENT', 'Manual de Identidade.pdf'), false);
  assert.equal(looksLikeCandidate('IMAGE', 'meu currículo'), false);
});

test('acha o passo do link depois da pergunta atual', () => {
  const steps = [
    { type: 'send_text', text: 'pergunta' },
    { type: 'wait_reply' },
    { type: 'wait' },
    { type: 'send_text', text: 'Escolhe aqui: https://crm.duacriativa.com.br/agendar/especialista' },
  ];
  assert.equal(bookingLinkStep(steps, 1), 3);
  assert.equal(bookingLinkStep(steps, 3), -1);
  assert.equal(bookingLinkStep([{ type: 'send_text', text: 'sem link' }], -1), -1);
});

test('bloco próprio "pediu_link" tem preferência, mesmo no fim da lista', () => {
  const steps = [
    { type: 'wait_reply' },
    { id: 'convite', type: 'send_text', text: 'https://x/agendar/especialista' },
    { type: 'end' },
    { id: 'pediu_link', type: 'add_tag' },
    { type: 'send_text', text: 'https://x/agendar/especialista' },
  ];
  assert.equal(bookingLinkStep(steps, 0), 3);
});

test('botão de template desvia pelo caminho dele; outra resposta segue por onReply', () => {
  const step = { onReply: 'escreveu', buttons: [{ title: 'Quero o plano', goto: 'quero' }, { title: 'Agora não', goto: 'agora_nao' }] };
  assert.equal(waitReplyTarget(step, 'Quero o plano'), 'quero');
  assert.equal(waitReplyTarget(step, 'agora nao'), 'agora_nao');
  assert.equal(waitReplyTarget(step, 'não sei ainda'), 'escreveu');
  assert.equal(waitReplyTarget({ onReply: 'escreveu' }, 'Quero o plano'), 'escreveu');
});

test('salvar o bot mantém os botões da espera e o passo de pagamento', () => {
  const [espera, pagamento] = sanitizeSteps([
    { id: 'espera', type: 'wait_reply', onReply: 'fim', buttons: [{ title: 'Quero o plano', goto: 'pag' }] },
    { id: 'pag', type: 'wait_payment', timeoutSeconds: 3600, reminders: [{ afterSeconds: 60, type: 'send_text', text: 'oi' }], onPaid: 'fim', onTimeout: 'end' },
    { id: 'fim', type: 'end' },
  ]) as any[];
  assert.deepEqual(espera.buttons, [{ title: 'Quero o plano', goto: 'pag' }]);
  assert.equal(pagamento.type, 'wait_payment');
  assert.equal(pagamento.onPaid, 'fim');
  assert.equal(pagamento.reminders.length, 1);
});

test('lembrete do pagamento sai de madrugada; os outros esperam as 9h', () => {
  // Clicou às 2h de Brasília (5h UTC): 23h30 depois é 1h30 de Brasília
  const since = new Date('2026-11-05T05:00:00Z');
  const hora = new Date('2026-11-06T04:30:00Z');
  const reminders = [{ afterSeconds: 84600, type: 'send_text' as const, text: 'oi' }];
  assert.equal(dueReminder(since, 0, { reminders, anyHour: true }, hora.getTime()), 0);
  assert.equal(waitPlan(since, 0, { timeoutSeconds: 3600 }, { reminders, anyHour: true }).reminderAt?.toISOString(), hora.toISOString());
  assert.equal(dueReminder(since, 0, { reminders }, hora.getTime()), null);
  assert.equal(waitPlan(since, 0, { timeoutSeconds: 3600 }, { reminders }).reminderAt?.toISOString(), '2026-11-06T12:00:00.000Z');
});

test('lê o @ da resposta à pergunta do Instagram', () => {
  const ok: [string, string][] = [
    ['@FrancineBrand', 'francinebrand'], ['francine.brand', 'francine.brand'], ['é @francine_brand.', 'francine_brand'],
    ['https://www.instagram.com/francinebrand/?hl=pt', 'francinebrand'], ['instagram.com/marca', 'marca'], ['o nosso é @marca2 tá', 'marca2'],
  ];
  for (const [text, handle] of ok) assert.equal(extractInstagramHandle(text), handle, text);
  for (const text of ['não', 'nao', 'Não tenho', 'ainda não temos', 'sim', 'ok', 'LINK', 'Francine Brand', '[áudio]', 'eu@gmail.com', 'minhaloja.com.br', '12345', 'https://instagram.com/p/abc123', '']) {
    assert.equal(extractInstagramHandle(text), null, text);
  }
});

test('sanitizeSteps mantém o passo do Instagram', () => {
  assert.ok(STEP_TYPES.includes('check_instagram'));
  const steps = sanitizeSteps([
    { id: 'tem', type: 'check_instagram', onKnown: 'fim' },
    { id: 'espera', type: 'wait_reply', captureInstagram: true, timeoutSeconds: 3600 },
    { id: 'fim', type: 'end' },
  ]) as any[];
  assert.equal(steps[0].type, 'check_instagram');
  assert.equal(steps[0].onKnown, 'fim');
  assert.equal(steps[1].captureInstagram, true);
});

test('descobre a origem pela resposta aberta', () => {
  const cases: [string, string | null][] = [
    ['Vi um anúncio', 'meta_ads'],
    ['foi uma propaganda no insta', 'meta_ads'],
    ['pesquisei no ChatGPT', 'chatgpt'],
    ['o chat gpt me recomendou vocês', 'chatgpt'],
    ['perguntei pra IA', 'chatgpt'],
    ['Instagram', 'instagram'],
    ['vi uns reels de vocês', 'instagram'],
    ['uma amiga me indicou', 'indicacao'],
    ['indicação da Fulana', 'indicacao'],
    ['pesquisei no google', 'google'],
    ['eu ia te chamar antes', null],
    ['oi', null],
    ['quero saber o preço', null],
  ];
  for (const [t, src] of cases) assert.equal(originFromAnswer(t)?.source ?? null, src, t);
  assert.equal(originFromAnswer('Vi um anúncio')?.origin, 'ADS');
  assert.equal(originFromAnswer('uma amiga me indicou')?.origin, 'REFERRAL');
});

test('pergunta de origem mantém classifyOrigin', () => {
  const steps = sanitizeSteps([{ id: 'espera', type: 'wait_reply', classifyOrigin: true, timeoutSeconds: 3600 }] as any);
  assert.equal((steps[0] as any).classifyOrigin, true);
});

test('lê o nome da resposta a "como posso te chamar?"', () => {
  const cases: [string, string][] = [
    ['Ana', 'Ana'], ['ana paula', 'Ana Paula'], ['ANA', 'Ana'], ['Me chamo Juliana', 'Juliana'],
    ['Oi! Meu nome é Carla Souza', 'Carla Souza'], ['Pode me chamar de Ju 😊', 'Ju'], ['sou a Bia, da Elegance', 'Bia'],
    ['Oi, tudo bem? Sou o Rafael', 'Rafael'], ['Ana de Souza', 'Ana de Souza'], ['Boa tarde! Fernanda', 'Fernanda'],
    ['Aqui é a Patrícia', 'Patrícia'], ['joão.', 'João'],
  ];
  for (const [t, want] of cases) assert.equal(extractPersonName(t), want, t);
});

test('não grava como nome o que não é nome', () => {
  for (const t of [
    'Instagram', 'Vi no Instagram', 'quanto custa?', 'oi', 'Bom dia', 'MODA CRM PLUS feminina', 'silvatecoo1', '@silvatecoo',
    'Quero saber o valor da gestão de tráfego', 'sim', '[áudio]', 'https://instagram.com/x', 'Loja Elegance', 'sou da marca X',
  ]) assert.equal(extractPersonName(t), null, t);
});

test('nome confiável só quando veio do formulário', () => {
  assert.equal(nameFromForm({ email: 'a@b.com' }), true);
  assert.equal(nameFromForm({ tags: ['trafego-pago'] }), true);
  assert.equal(nameFromForm({ saleModel: 'Loja física + online' }), true);
  assert.equal(nameFromForm({ email: null, tags: ['marca existente'] }), false);
});

test('nome não confirmado sai da mensagem sem apagar a linha', () => {
  const vars = { ...varsOf('MODA CRM PLUS feminina', '+5511960236937'), nome: '', primeiro_nome: '' };
  assert.equal(fillVars('Oi, {{primeiro_nome}}! Aqui é a Duda, da Dua 💜', vars), 'Oi! Aqui é a Duda, da Dua 💜');
  assert.equal(fillVars('Só mais uma coisinha, {{primeiro_nome}}: qual é o @?', vars), 'Só mais uma coisinha: qual é o @?');
  assert.equal(fillVars('Obrigada, {{primeiro_nome}}! 💜\n\nE como você chegou?', vars), 'Obrigada! 💜\n\nE como você chegou?');
  // Com nome: igual a antes
  assert.equal(fillVars('Oi, {{primeiro_nome}}!', varsOf('ana paula', null)), 'Oi, Ana!');
  // Outra variável vazia continua tirando a linha
  assert.equal(fillVars('Oi!\nVi que vocês vendem {{canal_venda}}.', { canal_venda: '' }), 'Oi!');
});

test('nome de empresa não vira saudação: Aline/GLAMFITX e Mariana/Flora Minha', () => {
  assert.equal(fillVars('Oi, {{primeiro_nome}}! Nossa conversa tá marcada', varsOf('GLAMFITX', null)), 'Oi! Nossa conversa tá marcada');
  assert.equal(fillVars('Oi, {{primeiro_nome}}!', varsOf('Aline', null, {}, 'GLAMFITX')), 'Oi, Aline!');
  assert.equal(fillVars('Oi, {{primeiro_nome}}!', varsOf('Aline (GLAMFITX)', null)), 'Oi, Aline!');
  assert.equal(fillVars('Oi, {{primeiro_nome}}!', varsOf('Flora Minha', null, {}, 'Flora Minha')), 'Oi!');
  assert.equal(fillVars('Oi, {{primeiro_nome}}!', varsOf('Mariana Elleri (Flora Minha)', null)), 'Oi, Mariana!');
});

test('passo "Já sabemos o nome?" e captureName passam na validação', () => {
  assert.ok(STEP_TYPES.includes('check_name'));
  const steps = sanitizeSteps([
    { id: 'tem', type: 'check_name', onUnknown: 'espera' },
    { id: 'pede', type: 'send_text', text: 'Como posso te chamar?' },
    { id: 'espera', type: 'wait_reply', captureName: true, timeoutSeconds: 3600 },
  ] as any);
  assert.equal(steps[0].type, 'check_name');
  assert.equal((steps[0] as any).onUnknown, 'espera');
  assert.equal((steps[2] as any).captureName, true);
});

test('nome não confirmado no começo da frase leva a vírgula junto', () => {
  const vars = { nome: '', primeiro_nome: '' };
  assert.equal(
    fillVars('{{primeiro_nome}}, se preferir pular as perguntas, me fala que já te mando o link 😉', vars),
    'Se preferir pular as perguntas, me fala que já te mando o link 😉',
  );
  assert.equal(fillVars('Oi! {{primeiro_nome}}, tudo bem?', vars), 'Oi! Tudo bem?');
  assert.equal(fillVars('Linha 1\n{{primeiro_nome}}: qual é o @?', vars), 'Linha 1\nQual é o @?');
  // Com nome, nada muda
  assert.equal(fillVars('{{primeiro_nome}}, se preferir', { nome: 'Ana', primeiro_nome: 'Ana' }), 'Ana, se preferir');
});

test('bot grande (79 passos, como o de produção) passa na validação', () => {
  const steps = Array.from({ length: 79 }, (_, i) => ({ id: `p${i}`, type: 'wait', seconds: 1 }));
  assert.equal(sanitizeSteps(steps as any).length, 79);
});


test('formulário: reconhece a mensagem do formulário do site', () => {
    assert.equal(isFormPrefill('Olá! Me chamo Kalel e acabei de preencher o formulário da Dua Criativa.\n\nQuero agendar minha reunião estratégica!'), true);
});
test('formulário: não confunde resposta de verdade', () => {
    assert.equal(isFormPrefill('quero agendar sim'), false);
    assert.equal(isFormPrefill('Vender mais'), false);
});

test('confirmação da reunião: entende quem vai, quem não vai e o resto', () => {
  for (const t of ['Confirmo presença', 'sim', 'Sim!', 'ok', 'Tá confirmado', 'pode confirmar', 'vou sim', 'Combinado, até amanhã', '👍 (reação)', '👍🏽', 'não vou faltar', 'não preciso remarcar'])
    assert.equal(meetingReply(t), 'yes', t);
  for (const t of ['Preciso remarcar', 'não vou conseguir', 'Ok, mas não consigo nesse horário', 'dá pra mudar o horário?', 'quero cancelar', 'Não', 'pode ser outro dia?', 'amanhã não posso'])
    assert.equal(meetingReply(t), 'no', t);
  for (const t of ['Obg', 'quanto custa?', '[áudio]', '❤️ (reação)', 'Pode ser às 10:00', 'simples', '', null])
    assert.equal(meetingReply(t), null, String(t));
});

test('salvar o bot mantém o passo de confirmação e os desvios', () => {
  const [passo] = sanitizeSteps([
    { id: 'conf', type: 'wait_confirm', seconds: 7200, onConfirm: 'fim', onDecline: 'end', onTimeout: 'fim' },
    { id: 'fim', type: 'end' },
  ]) as any[];
  assert.deepEqual(passo, { id: 'conf', type: 'wait_confirm', seconds: 7200, onConfirm: 'fim', onDecline: 'end', onTimeout: 'fim' });
  assert.ok(STEP_TYPES.includes('wait_confirm'));
});
