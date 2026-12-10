import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import { htmlToText, assertPublicUrl } from './page-text';
import { buildAgentSystem, DEFAULT_CONFIG, HANDOFF_TAG } from './agent-context';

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
