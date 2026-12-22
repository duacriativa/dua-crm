import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { htmlToText, assertPublicUrl } from './page-text';
import { buildAgentSystem, contactFacts, DEFAULT_CONFIG, HANDOFF_TAG } from './agent-context';

describe('htmlToText', () => {
  it('tira scripts e tags e mantém as linhas', () => {
    const r = htmlToText('<title>Loja &amp; Cia</title><script>x()</script><h1>Oi</h1><p>Frete <b>grátis</b>&nbsp;acima de R$ 300</p>');
    assert.equal(r.title, 'Loja & Cia');
    assert.equal(r.text, 'Oi\nFrete grátis acima de R$ 300');
  });
});

describe('assertPublicUrl', () => {
  it('recusa a rede interna e protocolos estranhos', async () => {
    for (const u of ['http://127.0.0.1/admin', 'http://192.168.0.10', 'localhost:3000', 'http://10.0.0.5', 'ftp://example.com']) {
      await assert.rejects(assertPublicUrl(u), undefined, u);
    }
  });
});

describe('buildAgentSystem', () => {
  it('no teste pede balões, a marca de passar para a equipe e inclui a base', () => {
    const s = buildAgentSystem(DEFAULT_CONFIG, 'Pergunta: Atendem atacado?\nResposta: Sim', { chat: true });
    assert.ok(s.includes('balões'));
    assert.ok(s.includes(HANDOFF_TAG));
    assert.ok(s.includes('Atendem atacado?'));
  });
  it('na sugestão pede uma mensagem só, sem a marca', () => {
    const s = buildAgentSystem(DEFAULT_CONFIG, '', { chat: false });
    assert.ok(s.includes('única mensagem'));
    assert.ok(!s.includes(HANDOFF_TAG));
  });
});

import { usageCost } from './agent-llm';

describe('usageCost', () => {
  it('Haiku: 12 mil do cache + 1.500 novos + 400 escritos', () => {
    const c = usageCost('claude-haiku-5-5', { inputTokens: 1500, cacheReadTokens: 12000, cacheWriteTokens: 0, outputTokens: 400 });
    assert.ok(Math.abs(c - 0.00047) < 1e-6, String(c));
  });
  it('Sonnet sem cache custa 20x o Haiku sem cache', () => {
    const u = { inputTokens: 13500, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 400 };
    assert.ok(Math.abs(usageCost('claude-sonnet-5-5', u) / usageCost('claude-haiku-5-5', u) - 20) < 1e-9);
  });
});

import { AI_SENDER, buildTranscript, parseAgentReply, typingDelayMs } from './agent-context';

describe('parseAgentReply', () => {
  it('separa balões e vê o pedido da equipe', () => {
    const r = parseAgentReply('[EQUIPE] Sobre valores, quem passa é a equipe.\n\nVou chamar alguém 😊');
    assert.equal(r.handoff, true);
    assert.deepEqual(r.bubbles, ['Sobre valores, quem passa é a equipe.', 'Vou chamar alguém 😊']);
  });
  it('sem a marca, não chama a equipe', () => {
    assert.equal(parseAgentReply('Oi! Tudo bem?').handoff, false);
  });
});

describe('buildTranscript', () => {
  it('nomeia cliente, IA e equipe', () => {
    const t = buildTranscript([
      { direction: 'INBOUND', type: 'TEXT', content: 'Oi' },
      { direction: 'OUTBOUND', type: 'TEXT', content: 'Oi! Qual seu nome?', senderName: AI_SENDER },
      { direction: 'INBOUND', type: 'AUDIO', content: '', transcription: 'Sou a Carla' },
      { direction: 'OUTBOUND', type: 'TEXT', content: 'Daniel aqui', senderName: 'Daniel' },
    ], 'Dua');
    assert.equal(t, 'Cliente: Oi\nDua: Oi! Qual seu nome?\nCliente: [áudio] Sou a Carla\nEquipe da Dua: Daniel aqui');
  });
});

describe('typingDelayMs', () => {
  it('fica entre 1,5 e 6 segundos', () => {
    assert.equal(typingDelayMs(''), 1500);
    assert.equal(typingDelayMs('x'.repeat(1000)), 6000);
  });
});

import { UNKNOWN_TAG } from './agent-context';

describe('não soube responder', () => {
  it('[NAO_SEI] chama a equipe e marca como pergunta sem resposta', () => {
    const r = parseAgentReply(`${UNKNOWN_TAG} Boa pergunta! Vou confirmar com a equipe e já te falo.`);
    assert.equal(r.unknown, true);
    assert.equal(r.handoff, true);
    assert.deepEqual(r.bubbles, ['Boa pergunta! Vou confirmar com a equipe e já te falo.']);
  });
  it('[EQUIPE] chama a equipe sem virar pergunta sem resposta', () => {
    const r = parseAgentReply('[EQUIPE] Sobre valores, vou chamar alguém.');
    assert.equal(r.unknown, false);
    assert.equal(r.handoff, true);
  });
  it('regra de nome: empresa nunca é nome da pessoa, pergunta o nome', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes('nome de empresa ou marca nunca é nome da pessoa'));
    assert.ok(sys.includes('pergunte de leve como pode chamar a pessoa'));
  });
  it('o prompt do chat explica as duas marcas', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes(UNKNOWN_TAG) && sys.includes(HANDOFF_TAG));
  });
});

describe('uma pergunta por vez', () => {
  it('corta os balões depois da primeira pergunta', () => {
    const r = parseAgentReply('Anotado, Daniel! Hoje vocês não investem em anúncios, certo?\n\nAgora me conta: qual é o maior desafio?');
    assert.deepEqual(r.bubbles, ['Anotado, Daniel! Hoje vocês não investem em anúncios, certo?']);
  });
  it('mantém os balões antes da pergunta', () => {
    const r = parseAgentReply('Anotado, moda feminina 👗\n\nE hoje onde vocês vendem?');
    assert.equal(r.bubbles.length, 2);
  });
  it('sem pergunta, mantém tudo', () => {
    assert.equal(parseAgentReply('Perfeito.\n\nJá chamo alguém da equipe.').bubbles.length, 2);
  });
});

import { currentInstructions, DEFAULT_INSTRUCTIONS as NEW_DEFAULT } from './agent-context';

describe('tom da equipe', () => {
  it('o prompt traz o jeito de escrever da equipe e proíbe "Anotado"', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes('vcs') && sys.includes('Anotado') && sys.includes('Nunca repita'));
  });
  it('tom profissional não leva as gírias', () => {
    const sys = buildAgentSystem({ ...DEFAULT_CONFIG, tone: 'profissional' }, '', { chat: true });
    assert.ok(!sys.includes('rsrs'));
  });
  it('roteiro padrão antigo salvo vira o novo', () => {
    const old = 'Você faz o primeiro atendimento da Dua Criativa, como uma SDR: entende o cliente, qualifica e marca uma conversa com a equipe.\nQualifique com uma pergunta por vez, nesta ordem, pulando o que o cliente já disse:\n1. Nome da pessoa e da marca.\n2. Segmento (moda atacado, varejo, outro) e onde vende hoje (loja, site, Instagram, WhatsApp).\n3. Quanto investe hoje em anúncios por mês, mais ou menos.\n4. Qual o maior desafio hoje nas vendas ou no marketing.\nDepois, repita o desafio com as palavras do cliente, pergunte se faz sentido e convide para uma conversa de 15 a 20 minutos com a equipe.\nChame a equipe quando o cliente pedir preço, proposta ou contrato, quando reclamar, ou quando você não souber responder.';
    assert.equal(currentInstructions(old), NEW_DEFAULT);
    assert.equal(currentInstructions(old.replace(/\n/g, '\r\n')), NEW_DEFAULT);
  });
  it('roteiro editado pela equipe fica como está', () => {
    assert.equal(currentInstructions('meu roteiro'), 'meu roteiro');
  });
  it('roteiro editado com o link antigo do Plano passa a mandar o link oficial', () => {
    const edited = 'meu roteiro: mande https://crm.duacriativa.com.br/plano-90-dias e agende em https://crm.duacriativa.com.br/agendar/especialista';
    assert.equal(currentInstructions(edited), 'meu roteiro: mande https://duacriativa.com/plano-90-dias e agende em https://crm.duacriativa.com.br/agendar/especialista');
  });
  it('base de conhecimento e histórico com o link antigo também são corrigidos no prompt', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, 'Plano: https://crm.duacriativa.com.br/plano-90-dias', { chat: true });
    assert.ok(!sys.includes('crm.duacriativa.com.br/plano-90-dias'));
    const tr = buildTranscript([{ direction: 'OUTBOUND', type: 'TEXT', content: 'te mando: https://crm.duacriativa.com.br/plano-90-dias', senderName: 'IA' }], 'Duda');
    assert.ok(tr.includes('https://duacriativa.com/plano-90-dias'));
  });
});

import { followUpDue, followUpHourOk, DEFAULT_FOLLOW_UP } from './agent-context';

describe('lembrete quando o cliente some', () => {
  const H = 3600_000, M = 60_000;
  const now = Date.UTC(2026, 11, 10, 15, 0); // 12h em Brasília
  const base = { now, cfg: DEFAULT_FOLLOW_UP, lastIsAi: true, nudges: 0 };

  it('1º lembrete só depois do tempo escolhido', () => {
    assert.equal(followUpDue({ ...base, lastAt: now - 20 * M, lastInboundAt: now - 21 * M }), null);
    assert.equal(followUpDue({ ...base, lastAt: now - 31 * M, lastInboundAt: now - 32 * M }), 1);
  });
  it('nada quando a última mensagem é do cliente ou da equipe', () => {
    assert.equal(followUpDue({ ...base, lastIsAi: false, lastAt: now - 2 * H, lastInboundAt: now - 2 * H }), null);
  });
  it('2º depois de 20h, ou antes de a janela de 24h fechar', () => {
    assert.equal(followUpDue({ ...base, nudges: 1, lastAt: now - 5 * H, lastInboundAt: now - 6 * H }), null);
    assert.equal(followUpDue({ ...base, nudges: 1, lastAt: now - 20 * H, lastInboundAt: now - 21 * H }), 2);
    assert.equal(followUpDue({ ...base, cfg: { ...DEFAULT_FOLLOW_UP, secondHours: 23 }, nudges: 1, lastAt: now - 22 * H, lastInboundAt: now - 23.1 * H }), 2);
  });
  it('nunca fora da janela de 24h nem depois de 2 lembretes', () => {
    assert.equal(followUpDue({ ...base, nudges: 1, lastAt: now - 23 * H, lastInboundAt: now - 24 * H }), null);
    assert.equal(followUpDue({ ...base, nudges: 2, lastAt: now - 3 * H, lastInboundAt: now - 4 * H }), null);
  });
  it('desligado não manda', () => {
    assert.equal(followUpDue({ ...base, cfg: { ...DEFAULT_FOLLOW_UP, enabled: false }, lastAt: now - 2 * H, lastInboundAt: now - 2 * H }), null);
  });
  it('só entre 8h e 21h de Brasília', () => {
    assert.equal(followUpHourOk(now), true);
    assert.equal(followUpHourOk(Date.UTC(2026, 11, 10, 2, 0)), false); // 23h
    assert.equal(followUpHourOk(Date.UTC(2026, 11, 10, 10, 30)), false); // 7h30
  });
  it('com call futura marcada, não cobra qualificação antes da véspera', () => {
    const quiet = { ...base, lastAt: now - 2 * H, lastInboundAt: now - 2 * H };
    // Reunião em 3 dias: silêncio nenhum vira cobrança
    assert.equal(followUpDue({ ...quiet, meetingStartAt: now + 3 * 24 * H, meetingStatus: 'SCHEDULED' }), null);
    assert.equal(followUpDue({ ...quiet, nudges: 1, lastAt: now - 20 * H, lastInboundAt: now - 21 * H, meetingStartAt: now + 3 * 24 * H, meetingStatus: 'SCHEDULED' }), null);
  });
  it('na véspera ou no dia da call, um lembrete só', () => {
    // Caso Rafael: terça 22/12 8h01, reunião quarta 23/12 14h15 (Brasília)
    const eve = Date.UTC(2026, 11, 22, 11, 1);
    const meetingAt = Date.UTC(2026, 11, 23, 17, 15);
    const quiet = { now: eve, cfg: DEFAULT_FOLLOW_UP, lastIsAi: true, nudges: 0, lastAt: eve - 8 * H, lastInboundAt: eve - 9 * H, meetingStartAt: meetingAt, meetingStatus: 'SCHEDULED' };
    assert.equal(followUpDue(quiet), 1);
    // Já lembrou uma vez: não cobra de novo
    assert.equal(followUpDue({ ...quiet, nudges: 1 }), null);
    // No dia da reunião também vale, se ainda não lembrou
    const dayOf = Date.UTC(2026, 11, 23, 11, 0);
    assert.equal(followUpDue({ ...quiet, now: dayOf, lastAt: dayOf - 2 * H, lastInboundAt: dayOf - 3 * H }), 1);
  });
  it('sem call, cancelada ou passada: follow-up normal', () => {
    const quiet = { ...base, lastAt: now - 2 * H, lastInboundAt: now - 2 * H };
    assert.equal(followUpDue(quiet), 1);
    assert.equal(followUpDue({ ...quiet, meetingStartAt: now + 3 * 24 * H, meetingStatus: 'CANCELLED' }), 1);
    assert.equal(followUpDue({ ...quiet, meetingStartAt: now - 24 * H, meetingStatus: 'SCHEDULED' }), 1);
    assert.equal(followUpDue({ ...quiet, meetingStartAt: now - 24 * H, meetingStatus: 'COMPLETED' }), 1);
  });
});

import { dropRepeats } from './agent-context';

describe('não repetir mensagem', () => {
  it('tira balão igual ou quase igual ao que a IA já mandou', () => {
    assert.deepEqual(dropRepeats(['Oie, Daniel! tudo bem? :)'], ['oie daniel, tudo bem?']), []);
    assert.deepEqual(dropRepeats(['Oie, Daniel!', 'o que mais trava hoje?'], ['Oie, Daniel!']), ['o que mais trava hoje?']);
  });
  it('tira repetição dentro da mesma resposta e balão vazio', () => {
    assert.deepEqual(dropRepeats(['bora!', 'Bora!!', ' '], []), ['bora!']);
  });
  it('o exemplo de cumprimento não tem pergunta', () => {
    const sys = buildAgentSystem({ ...DEFAULT_CONFIG }, '', { chat: true });
    assert.ok(!sys.includes('tudo bem? :)'));
    assert.ok(sys.includes('Primeiro contato (sua primeira resposta da conversa)'));
  });
});

import { stripScriptTalk, parseAgentReply as parseReply2 } from './agent-context';

describe('não citar o roteiro', () => {
  it('tira "Na pergunta 3 do roteiro:"', () => {
    const t = 'Entendi, o orgânico já traz gente. Na pergunta 3 do roteiro: quando alguém chama no WhatsApp, pergunta preço e some, vcs correm atrás depois?';
    const out = stripScriptTalk(t);
    assert.ok(!/roteiro|pergunta 3/i.test(out), out);
    assert.ok(out.includes('quando alguém chama no WhatsApp'));
  });
  it('tira "seguindo o roteiro" e deixa o resto', () => {
    assert.equal(stripScriptTalk('seguindo o roteiro, me conta: vcs rodam anúncio?'), 'me conta: vcs rodam anúncio?');
  });
  it('não mexe em texto normal', () => {
    assert.equal(stripScriptTalk('ahh legal, atacado e varejo junto então'), 'ahh legal, atacado e varejo junto então');
  });
  it('vale no parse da resposta', () => {
    const { bubbles } = parseReply2('faz sentido!\n\nPergunta 3: vcs correm atrás de quem some?');
    assert.deepEqual(bubbles, ['faz sentido!', 'vcs correm atrás de quem some?']);
  });
  it('a regra está no prompt', () => {
    assert.ok(buildAgentSystem(DEFAULT_CONFIG, '', { chat: true }).includes('Nunca mencione roteiro'));
  });
});

describe('roteiro que qualifica', () => {
  it('pergunta o momento e o faturamento, apresenta a Dua e filtra quem não tem perfil', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes('quanto fatura por mês'));
    assert.ok(sys.includes('Quem é a Dua'));
    assert.ok(sys.includes('não mande o link'));
    assert.ok(sys.includes('nunca "zap"'));
  });
  it('quem está começando recebe a oferta do Plano 90 Dias, com o valor da agência e o link', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes('Plano de Conteúdo 90 Dias'));
    assert.ok(sys.includes('R$297') && sys.includes('R$2.500'));
    assert.ok(sys.includes('https://duacriativa.com/plano-90-dias'));
    assert.ok(!sys.includes('crm.duacriativa.com.br/plano-90-dias'));
  });
  it('caso GLAMFITX: marca começando sem faturamento declarado não recebe oferta presumida de Plano', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes('Começando não é sinônimo de sem orçamento'));
    assert.ok(sys.includes('nunca presuma falta de orçamento'));
    assert.ok(!sys.includes('ainda não tem esse valor pra investir todo mês'));
    assert.ok(sys.includes('pergunte o formato'));
  });
  it('pergunta de formato inclui gestão como opção explícita', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes('alguém cuidando do Instagram pra ela'));
    assert.ok(sys.includes('ter alguém cuidando do Instagram (gestão de social media)'));
  });
  it('Plano só entra depois de qualificação real, e recusa encaminha sem insistir', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes('só entra depois de qualificação real'));
    assert.ok(sys.includes('rota do questionário indicando o Plano'));
    assert.ok(sys.includes('não insista'));
    assert.ok(sys.includes('https://duacriativa.com/plano-90-dias'));
  });
  it('a guarda vale mesmo com roteiro editado salvo no banco', () => {
    const sys = buildAgentSystem({ ...DEFAULT_CONFIG, instructions: 'Roteiro editado qualquer.' }, '', { chat: true });
    assert.ok(sys.includes('Regra de orçamento e formato'));
    assert.ok(sys.includes('nunca presuma falta de orçamento'));
  });
  it('conta o faturamento do negócio todo e adianta o valor do tráfego', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes('private label'));
    assert.ok(sys.includes('R$1.800') && sys.includes('R$50 por dia'));
    assert.ok(sys.includes('nunca ofereça desconto'));
  });
  it('quem tinha o roteiro padrão anterior passa para o novo', () => {
    const prev = DEFAULT_CONFIG.instructions; // DEFAULT_CONFIG usa o novo
    assert.equal(currentInstructions(prev), prev);
  });
});

describe('contactFacts', () => {
  it('mostra o que veio do formulário e some quando não tem nada', () => {
    const t = contactFacts({ monthlyRevenue: 'R$ 10 a 50 mil', saleModel: 'loja online', instagramHandle: '@marca' });
    assert.match(t, /faturamento por mês: R\$ 10 a 50 mil/);
    assert.match(t, /onde vende: loja online/);
    assert.match(t, /Instagram da marca: @marca\n?$/);
    assert.equal(contactFacts({}), '');
  });
});

import { stripSelfCorrection } from './agent-context';

describe('primeiro contato', () => {
  it('tira a autocorreção e mantém o "tudo bem por aí?"', () => {
    assert.equal(stripSelfCorrection('Oi, Guilherme! Tudo bem por aí? Não, pera, sem "tudo bem" rsrs'), 'Oi, Guilherme! Tudo bem por aí?');
  });
  it('o "tudo bem?" não corta a pergunta de verdade', () => {
    const r = parseAgentReply('Oi, Guilherme! Tudo bem por aí?\n\nQue bom ter você aqui na Dua. Como posso te ajudar?');
    assert.deepEqual(r.bubbles, ['Oi, Guilherme! Tudo bem por aí?', 'Que bom ter você aqui na Dua. Como posso te ajudar?']);
  });
  it('continua cortando depois da primeira pergunta de verdade', () => {
    const r = parseAgentReply('Oi! Tudo bem?\n\nComo posso te ajudar?\n\nE vcs vendem no atacado?');
    assert.equal(r.bubbles.length, 2);
  });
  it('não mexe em frase normal', () => {
    assert.equal(stripSelfCorrection('opa, que legal! e hoje vcs vendem mais no atacado?'), 'opa, que legal! e hoje vcs vendem mais no atacado?');
  });
  it('o prompt pede boas-vindas profissionais para quem só manda oi', () => {
    const sys = buildAgentSystem(DEFAULT_CONFIG, '', { chat: true });
    assert.ok(sys.includes('Como posso te ajudar?'));
    assert.ok(sys.includes('Nunca se corrija no texto'));
    assert.ok(sys.includes('Nada de risada, gíria ou brincadeira'));
  });
  it('o roteiro padrão novo tem as boas-vindas', () => {
    assert.ok(NEW_DEFAULT.includes('dê as boas-vindas à Dua'));
  });
});

// ── Agenda na conversa ──────────────────────────────────────────────────────
import { bookingPrompt, extractBooking, pickAiSlots, slotLabel } from './agent-booking';

describe('agenda na conversa', () => {
  const TZ = 'America/Sao_Paulo';
  // 18/12 (sexta) e 19/12 (sábado), horários de Brasília (UTC-3)
  const days = {
    '2026-12-18': ['2026-12-18T12:00:00.000Z', '2026-12-18T13:00:00.000Z', '2026-12-18T17:00:00.000Z', '2026-12-18T18:00:00.000Z'],
    '2026-12-19': ['2026-12-19T12:30:00.000Z', '2026-12-19T19:00:00.000Z'],
    '2026-12-22': ['2026-12-22T13:00:00.000Z'],
  };

  it('escreve o horário como gente: dia da semana, data e hora', () => {
    assert.equal(slotLabel('2026-12-18T13:00:00.000Z', TZ), 'sexta, 18/12, às 10h');
    assert.equal(slotLabel('2026-12-19T12:30:00.000Z', TZ), 'sábado, 19/12, às 9h30');
  });

  it('oferece manhã e tarde dos 2 primeiros dias livres', () => {
    const s = pickAiSlots(days, TZ);
    assert.deepEqual(s.map((x) => x.startAt), [
      '2026-12-18T12:00:00.000Z', '2026-12-18T17:00:00.000Z', '2026-12-19T12:30:00.000Z', '2026-12-19T19:00:00.000Z',
    ]);
    assert.deepEqual(s.map((x) => x.id), ['H1', 'H2', 'H3', 'H4']);
  });

  it('completa com outros dias quando falta horário', () => {
    const s = pickAiSlots({ '2026-12-18': ['2026-12-18T12:00:00.000Z'], '2026-12-22': ['2026-12-22T13:00:00.000Z', '2026-12-22T18:00:00.000Z'] }, TZ);
    assert.equal(s.length, 3);
    assert.deepEqual(pickAiSlots({}, TZ), []);
  });

  it('lê a marcação com e sem e-mail e tira ela do texto', () => {
    const a = extractBooking('[MARCAR:H2 Ana@Loja.com.br] fechado, Ana! quinta às 14h então =)');
    assert.equal(a.slotId, 'H2');
    assert.equal(a.email, 'ana@loja.com.br');
    assert.equal(a.text, 'fechado, Ana! quinta às 14h então =)');
    const b = extractBooking('[marcar: h1]\n\nprontinho!');
    assert.equal(b.slotId, 'H1');
    assert.equal(b.email, null);
    assert.equal(extractBooking('qual horário fica melhor?').slotId, null);
  });

  it('o prompt traz os horários e, com reunião marcada, não oferece nada', () => {
    const p = bookingPrompt({ slots: pickAiSlots(days, TZ), bookingUrl: 'https://x/agendar/especialista' });
    assert.ok(p.includes('H1: sexta, 18/12, às 9h') && p.includes('[MARCAR:H1'));
    const q = bookingPrompt({ slots: [], bookingUrl: 'https://x', scheduledLabel: 'qui., 18/12 às 10:00' });
    assert.ok(q.includes('já tem reunião marcada') && !q.includes('H1'));
    // Call marcada: qualificação acabou, sem pergunta nova nem tarefa antes da reunião
    assert.ok(q.includes('não faça pergunta nova de qualificação'));
    assert.ok(p.includes('nada de pergunta nova de qualificação'));
    assert.equal(bookingPrompt({ slots: [], bookingUrl: 'https://x' }), '');
  });
});
