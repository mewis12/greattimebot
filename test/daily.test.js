'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { setup, app, guild, settings } = require('./fixtures/dashboard');
const db = require('../shared/db');
const daily = require('../bot/services/daily');
const prefixXp = require('../bot/prefixCommands/xp');
const { buildCatalog } = require('../dashboard/catalog');
const prefixEvent = require('../bot/events/prefixCommands');
const xpService = require('../bot/services/xp');

const baseSettings = () => ({ xp: {
  levelBaseXp: 100,
  levelExponent: 2,
  daily: { enabled: true, minXp: 500, maxXp: 1500, cooldownHours: 24 }
} });

test('!daily is registered as a prefix-only XP command and appears in help catalog', () => {
  const command = prefixXp.find((item) => item.name === 'daily');
  assert.ok(command);
  assert.equal(typeof command.run, 'function');
  const entry = buildCatalog().flatMap((group) => group.commands).find((item) => item.name === 'daily');
  assert.equal(entry.prefix, true);
  assert.equal(entry.slash, false);
});

test('Daily Rewards chooses every integer in the configured inclusive range', () => {
  const seen = new Set();
  for (let i = 0; i <= 1000; i++) seen.add(daily.randomReward(500, 1500, () => (i + 0.5) / 1001));
  assert.equal(seen.size, 1001);
  assert.equal(Math.min(...seen), 500);
  assert.equal(Math.max(...seen), 1500);
});

test('Daily claim keeps cooldown across a service restart and detects level-up', async (t) => {
  const original = db.claimDailyReward;
  t.after(() => { db.claimDailyReward = original; });
  const calls = [];
  let next = {
    claimed: true, old_xp: 900, old_level: 3, xp: 2100, level: 4,
    claimed_at: 1_000, next_claim_at: 87_400_000
  };
  db.claimDailyReward = async (...args) => { calls.push(args); return next; };
  const first = await daily.claim(guild, baseSettings(), 'user-1', 1200, 1000);
  assert.equal(first.claimed, true);
  assert.equal(first.oldLevel, 3);
  assert.equal(first.level, 4);
  assert.equal(first.nextClaimAt, 87_400_000);
  assert.equal(calls[0][3], 24 * 60 * 60 * 1000);

  next = {
    claimed: false, old_xp: 2100, old_level: 4, xp: 2100, level: 4,
    claimed_at: 1_000, next_claim_at: 87_400_000
  };
  delete require.cache[require.resolve('../bot/services/daily')];
  const restartedDaily = require('../bot/services/daily');
  const blocked = await restartedDaily.claim(guild, baseSettings(), 'user-1', 1200, 2_000);
  assert.equal(blocked.claimed, false);
  assert.equal(blocked.remainingMs, 87_398_000);
  assert.match(restartedDaily.formatRemaining(blocked.remainingMs), /1 д/);
});

test('Concurrent Daily claims result in one successful award', async (t) => {
  const original = db.claimDailyReward;
  t.after(() => { db.claimDailyReward = original; });
  let claimed = false;
  db.claimDailyReward = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (claimed) return { claimed: false, old_xp: 500, old_level: 2, xp: 500, level: 2, claimed_at: 1000, next_claim_at: 2000 };
    claimed = true;
    return { claimed: true, old_xp: 0, old_level: 0, xp: 500, level: 2, claimed_at: 1000, next_claim_at: 2000 };
  };
  const [a, b] = await Promise.all([
    daily.claim(guild, baseSettings(), 'user-2', 500, 1000),
    daily.claim(guild, baseSettings(), 'user-2', 500, 1000)
  ]);
  assert.equal([a, b].filter((result) => result.claimed).length, 1);
});

test('Prefix command suppresses duplicate in-flight requests', async (t) => {
  const command = prefixXp.find((item) => item.name === 'daily');
  const original = daily.claim;
  t.after(() => { daily.claim = original; });
  daily.claim = async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { claimed: true, reward: 500, xp: 500, oldLevel: 0, level: 2, nextClaimAt: Date.now() + 1000 };
  };
  const replies = [];
  const ctx = {
    guild: { id: 'guild-spam' },
    author: { id: 'user-spam', tag: 'User', displayAvatarURL: () => 'https://x.test/avatar.png' },
    member: null,
    channel: {},
    settings: baseSettings(),
    reply: (payload) => { replies.push(payload); },
    error: () => { throw new Error('unexpected error'); }
  };
  await Promise.all([command.run(ctx), command.run(ctx)]);
  assert.equal(replies.length, 1);
});

test('Message XP is skipped for !daily so atomic claim cannot be overwritten', async (t) => {
  const originalSettings = db.getSettings;
  const originalHandle = xpService.handleMessage;
  t.after(() => { db.getSettings = originalSettings; xpService.handleMessage = originalHandle; });
  db.getSettings = async () => ({ prefix: '!', xp: {} });
  let automaticCalls = 0;
  xpService.handleMessage = async () => { automaticCalls++; };
  const baseMessage = { guild: { id: 'guild-event' }, author: { bot: false }, content: '!daily' };
  await prefixEvent.execute(baseMessage, { prefixCommands: new Map() });
  assert.equal(automaticCalls, 0);
  await prefixEvent.execute({ ...baseMessage, content: '!hello' }, { prefixCommands: new Map() });
  assert.equal(automaticCalls, 1);
});

test('Dashboard validates and persists Daily Rewards settings', async (t) => {
  const cleanup = setup();
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); cleanup(); });
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  async function visit(path, body) {
    const response = await fetch(base + path, {
      redirect: 'manual', headers: { cookie }, method: body ? 'POST' : 'GET', body
    });
    const updated = response.headers.get('set-cookie');
    if (updated) cookie = updated.split(';')[0];
    return response;
  }
  const oauth = await visit('/auth/discord');
  const state = new URL(oauth.headers.get('location')).searchParams.get('state');
  await visit(`/auth/callback?code=example&state=${encodeURIComponent(state)}`);
  const route = `/dashboard/${guild.id}`;
  const page = await (await visit(route)).text();
  const csrf = page.match(/name="_csrf" value="([^"]+)"/)[1];
  const common = {
    _csrf: csrf, xp_enabled: 'on', perMessage: '10', messageCooldownSec: '60',
    perVoiceMinute: '5', announceLevelUp: 'on', levelUpMessage: '🎉 {user}',
    levelBaseXp: '100', levelExponent: '2', dailyMinXp: '700', dailyMaxXp: '1700', dailyCooldownHours: '12'
  };
  let response = await visit(`${route}/xp`, new URLSearchParams({ ...common, daily_enabled: 'on' }));
  assert.equal(response.headers.get('location'), `${route}?saved=xp#xp`);
  assert.deepEqual(settings.xp.daily, { enabled: true, minXp: 700, maxXp: 1700, cooldownHours: 12 });

  response = await visit(`${route}/xp`, new URLSearchParams({ ...common }));
  assert.equal(response.headers.get('location'), `${route}?saved=xp#xp`);
  assert.equal(settings.xp.daily.enabled, false);

  response = await visit(`${route}/xp`, new URLSearchParams({ ...common, dailyMinXp: '1800', dailyMaxXp: '700' }));
  assert.equal(response.headers.get('location'), `${route}?saved=xp_error#xp`);
  assert.equal(settings.xp.daily.minXp, 700);

  response = await visit(`${route}/xp`, new URLSearchParams({ _csrf: csrf, daily_reset: '1' }));
  assert.equal(response.headers.get('location'), `${route}?saved=xp#xp`);
  assert.deepEqual(settings.xp.daily, { enabled: true, minXp: 500, maxXp: 1500, cooldownHours: 24 });
});
