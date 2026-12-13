'use strict';

// The giveaway service imports the shared Supabase layer. Keep this unit test
// independent from a developer's real .env and never make a network request.
Object.assign(process.env, {
  NODE_ENV: 'test',
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_SERVICE_KEY: 'fixture-only'
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildEmbed } = require('../bot/services/giveaways');

const baseGiveaway = (prize) => ({
  id: 7,
  prize,
  winners: 1,
  ends_at: Date.now() + 60_000,
  host_id: null,
  required_roles: [],
  excluded_roles: [],
  requirement: null
});

test('Giveaway role prizes render the role mention outside the embed title', () => {
  const data = buildEmbed(baseGiveaway('<@&1533407706608832603>'), 0, 'active').toJSON();
  assert.equal(data.title, '🧡 Розыгрыш');
  const prize = data.fields.find((field) => field.name === 'Приз');
  assert.ok(prize);
  assert.equal(prize.value, '<@&1533407706608832603>');
});

test('Regular giveaway prizes keep the existing title layout', () => {
  const data = buildEmbed(baseGiveaway('Discord Nitro'), 0, 'active').toJSON();
  assert.equal(data.title, '🧡 Discord Nitro');
  assert.equal(data.fields.some((field) => field.name === 'Приз'), false);
});

