import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { greetingFirstName, looksLikeCompanyName, splitPersonCompany, templateGreetingName } from './person-name.util';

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
});

test('parece empresa: marca, caixa alta e palavras de loja', () => {
  assert.equal(looksLikeCompanyName('MODA CRM PLUS feminina'), true);
  assert.equal(looksLikeCompanyName('Loja Elegance'), true);
  assert.equal(looksLikeCompanyName('Santa Passion', 'Santa Passion'), true);
  assert.equal(looksLikeCompanyName('+55 85 98961-2980'), true);
  assert.equal(looksLikeCompanyName('Aline'), false);
  assert.deepEqual(splitPersonCompany('Aline (GLAMFITX)'), { person: 'Aline', company: 'GLAMFITX' });
});
