'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { stylePayload, inferKind } = require('../bot/services/messages');

test('Short command responses use the Midnight message skin', () => {
  assert.equal(inferKind('✅ Готово'), 'success');
  assert.equal(inferKind('⛔ Нет доступа'), 'error');
  const styled = stylePayload({ content: 'Команда выполнена.', ephemeral: true });
  assert.equal(styled.content, undefined);
  assert.equal(styled.ephemeral, true);
  assert.equal(styled.embeds.length, 1);
  assert.equal(styled.embeds[0].data.footer.text, 'GreatTime • Midnight');
});

test('Existing custom embeds are preserved', () => {
  const embed = { data: { title: 'Сложный ответ' } };
  const payload = { embeds: [embed], content: 'Подпись', components: [] };
  assert.equal(stylePayload(payload), payload);
});

