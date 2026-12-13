'use strict';

Object.assign(process.env, {
  NODE_ENV: 'test',
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_SERVICE_KEY: 'fixture-only'
});

const test = require('node:test');
const assert = require('node:assert/strict');
const achievements = require('../bot/services/achievements');
const prefixXp = require('../bot/prefixCommands/xp');
const db = require('../shared/db');
const xpService = require('../bot/services/xp');

const settings = {
  xp: { levelBaseXp: 100, levelExponent: 2, daily: { cooldownHours: 24 } }
};

test('Достижения считаются из существующей XP-истории и сохраняются после перезапуска', async () => {
  const now = 1_700_000_000_000;
  const profile = await achievements.getProfile('guild-1', 'user-1', {
    settings,
    xp: 10_000,
    level: 10,
    now,
    stats: {
      dailyCount: 30,
      messageCount: 100,
      voiceMinutes: 60,
      giveawayWins: 1,
      dailyTimestamps: [now, now - 86_400_000, now - 2 * 86_400_000, now - 3 * 86_400_000, now - 4 * 86_400_000, now - 5 * 86_400_000, now - 6 * 86_400_000]
    }
  });
  assert.equal(profile.count, 8);
  assert.equal(profile.total, achievements.CATALOG.length);
  assert.ok(profile.unlocked.some((item) => item.id === 'daily_streak_7'));
  assert.equal(achievements.calculateDailyStreak([now, now - 3 * 86_400_000], now), 1);
});

test('Команда !achievements зарегистрирована и показывает прогресс', async (t) => {
  const command = prefixXp.find((item) => item.name === 'achievements');
  assert.ok(command);
  assert.deepEqual(command.aliases, ['ach', 'badges']);
  const originalRank = db.getXpRank;
  const originalStats = db.getAchievementStats;
  t.after(() => {
    db.getXpRank = originalRank;
    db.getAchievementStats = originalStats;
  });
  db.getXpRank = async () => ({ xp: 100, rank: 1 });
  db.getAchievementStats = async () => ({ dailyCount: 1, dailyTimestamps: [Date.now()] });
  const replies = [];
  await command.run({
    args: [],
    author: { id: 'user-1', username: 'mewis', displayAvatarURL: () => 'https://x.test/avatar.png' },
    guild: { id: 'guild-1' },
    settings,
    client: {},
    reply: (payload) => replies.push(payload),
    error: () => { throw new Error('unexpected error'); }
  });
  assert.equal(replies.length, 1);
  assert.match(replies[0].embeds[0].data.title, /Достижения/);
});

test('Уровень останавливается на 100, а XP после потолка сохраняется', () => {
  db.setXpFormula(100, 2);
  assert.equal(db.MAX_LEVEL, 100);
  assert.equal(db.xpToLevel(1_000_000_000), 100);
  const embed = xpService.buildXpEmbed(
    { id: 'user-1', displayAvatarURL: () => 'https://x.test/avatar.png' },
    { xp: 1_000_000_000, rank: 1 },
    settings
  ).toJSON();
  assert.match(embed.title, /100/);
  assert.match(embed.description, /максимальный уровень/);
  assert.match(embed.fields.find((field) => field.name === '📈 До уровня').value, /Максимальный/);
});

