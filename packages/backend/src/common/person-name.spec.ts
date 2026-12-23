import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { greetingFirstName, looksLikeCompanyName, personNameProfile, splitPersonCompany, stripCompanyGreeting, templateGreetingName } from './person-name.util';

test('pessoa x empresa: casos Aline/GLAMFITX e Mariana/Flora Minha', () => {
  // Só empresa cadastrada: saudação neutra, nunca "Oi, Glamfitx" nem "Oi, Flora"
  assert.equal(greetingFirstName('GLAMFITX'), null);
  assert.equal(templateGreetingName('GLAMFITX'), 'pessoal');
  assert.equal(greetingFirstName('Flora Minha', 'Flora Minha'), null);
  assert.equal(templateGreetingName('Flora Minha', 'Flora Minha'), 'pessoal');
  // Nome da pessoa confirmado, empresa no campo dela ou entre parênteses
  assert.equal(greetingFirstName('Aline', 'GLAMFITX'), 'Aline');
  assert.equal(greetingFirstName('Aline (GLAMFITX)'), 'Aline');
  assert.equal(greetingFirstName('Mariana Elleri', 'Flora Minha'), 'Mariana');
  assert.equal(greetingFirstName('Mariana Elleri (Flora Minha)'), 'Mariana');
});

test('nome de pessoa comum segue valendo', () => {
  assert.equal(greetingFirstName('Brenno'), 'Brenno');
  assert.equal(greetingFirstName('BRUNA @santapassion'), 'Bruna');
  assert.equal(greetingFirstName('ana paula'), 'Ana');
  assert.equal(greetingFirstName('Natanael Barbosa', 'Francine Brand'), 'Natanael');
  assert.equal(greetingFirstName('Maria Clara Souza'), 'Maria');
  assert.equal(greetingFirstName('João Pedro Almeida'), 'João');
  assert.equal(greetingFirstName('Fernanda Lima', 'MODA CRM PLUS feminina'), 'Fernanda');
  assert.equal(looksLikeCompanyName('Maria Clara Souza'), false);
});

test('caso MODA CRM PLUS feminina: neutro, pergunta o nome, nunca "Oi, Moda"', () => {
  assert.equal(looksLikeCompanyName('MODA CRM PLUS feminina'), true);
  assert.equal(greetingFirstName('MODA CRM PLUS feminina'), null);
  assert.equal(templateGreetingName('MODA CRM PLUS feminina'), 'pessoal');
  const profile = personNameProfile('MODA CRM PLUS feminina');
  assert.ok(profile.includes('Nome da pessoa ainda não confirmado'));
  assert.ok(profile.includes('pergunte de leve como pode chamar a pessoa'));
  assert.ok(!profile.includes('Nome da pessoa: Moda'));
  // Trava na saída, inclusive copiando os lembretes reais de 22 e 23/12
  assert.equal(
    stripCompanyGreeting('Oi, Moda! Ainda tá por aí?', 'MODA CRM PLUS feminina'),
    'Oi! Ainda tá por aí?',
  );
  assert.equal(
    stripCompanyGreeting('Tudo bem, Moda! Sem pressa =) se agora não for o melhor momento, é só me chamar aqui.', 'MODA CRM PLUS feminina'),
    'Tudo bem! Sem pressa =) se agora não for o melhor momento, é só me chamar aqui.',
  );
  assert.equal(stripCompanyGreeting('Moda, ainda tá por aí?', 'MODA CRM PLUS feminina'), 'Ainda tá por aí?');
  // Com nome de pessoa confirmado, a saudação fica intacta
  assert.equal(stripCompanyGreeting('Oi, Aline! Tudo bem?', 'Aline', 'GLAMFITX'), 'Oi, Aline! Tudo bem?');
  assert.equal(stripCompanyGreeting('Oi, Mariana! Tudo bem?', 'Mariana Elleri', 'Flora Minha'), 'Oi, Mariana! Tudo bem?');
});

test('parece empresa: marca, caixa alta e palavras de loja', () => {
  assert.equal(looksLikeCompanyName('MODA CRM PLUS feminina'), true);
  assert.equal(looksLikeCompanyName('Loja Elegance'), true);
  assert.equal(looksLikeCompanyName('Santa Passion', 'Santa Passion'), true);
  assert.equal(looksLikeCompanyName('+55 85 98961-2980'), true);
  assert.equal(looksLikeCompanyName('Aline'), false);
  assert.deepEqual(splitPersonCompany('Aline (GLAMFITX)'), { person: 'Aline', company: 'GLAMFITX' });
});
