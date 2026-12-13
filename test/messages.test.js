'use strict';

Object.assign(process.env, {
  NODE_ENV: 'test',
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_SERVICE_KEY: 'fixture-only'
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { stylePayload, inferKind } = require('../bot/services/messages');
const db = require('../shared/db');
const prefixXp = require('../bot/prefixCommands/xp');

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

test('Leader XP command still builds its Embed after message styling', async (t) => {
  const command = prefixXp.find((item) => item.name === 'leaderxp');
  const original = db.topXp;
  t.after(() => { db.topXp = original; });
  db.topXp = async () => [{ user_id: 'user-1', xp: 2500, level: 5 }];
  const replies = [];
  await command.run({ guild: { id: 'guild-1' }, reply: (payload) => replies.push(payload) });
  assert.equal(replies.length, 1);
  assert.equal(replies[0].embeds[0].data.title, '🏆 Топ по XP');
});

