'use strict';

Object.assign(process.env, {
  NODE_ENV: 'test',
  SUPABASE_URL: 'https://example.invalid',
  SUPABASE_SERVICE_KEY: 'fixture-only'
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection, PermissionFlagsBits } = require('discord.js');
const db = require('../shared/db');
const { buildUserEmbed } = require('../bot/services/userinfo');

test('Midnight profile keeps account data and adds XP progress and Daily status', async (t) => {
  const originals = {
    getSettings: db.getSettings,
    setXpFormula: db.setXpFormula,
    getXpRank: db.getXpRank,
    getWarnings: db.getWarnings,
    getModHistory: db.getModHistory,
    getAchievementStats: db.getAchievementStats
  };
  t.after(() => Object.assign(db, originals));

  db.getSettings = async () => ({
    xp: { levelBaseXp: 100, levelExponent: 2, daily: { enabled: true, cooldownHours: 24 } }
  });
  db.getXpRank = async () => ({ xp: 2_775, level: 99, rank: 2, daily_claimed_at: Date.now() });
  db.getWarnings = async () => [{ id: 1 }];
  db.getModHistory = async () => [{ type: 'ban' }, { type: 'mute' }, { type: 'kick' }];
  db.getAchievementStats = async () => ({
    dailyCount: 1, messageCount: 42, voiceMinutes: 0, giveawayWins: 0,
    dailyTimestamps: [Date.now()]
  });

  const everyone = { id: 'guild-1', position: 0 };
  const moderator = { id: 'role-1', position: 3 };
  const member = {
    displayColor: 0xc084fc,
    displayName: 'mewis', nickname: 'Мевис',
    joinedTimestamp: 1_700_000_000_000,
    premiumSince: null, premiumSinceTimestamp: null,
    roles: {
      cache: new Collection([[everyone.id, everyone], [moderator.id, moderator]]),
      highest: moderator
    },
    permissions: { has: (flag) => flag === PermissionFlagsBits.ManageMessages }
  };
  const guild = {
    id: everyone.id,
    name: 'Север',
    members: { fetch: async () => member }
  };
  const user = {
    id: 'user-1', tag: 'mewis', username: 'mewis', globalName: 'Мевис', bot: false,
    createdTimestamp: 1_600_000_000_000,
    displayAvatarURL: () => 'https://example.invalid/avatar.png'
  };

  const data = (await buildUserEmbed(guild, user)).toJSON();
  assert.equal(data.title, 'mewis');
  assert.match(data.description, /`user-1`/);
  assert.match(data.fields.find((field) => field.name === '📊 Уровень').value, /25%/);
  assert.match(data.fields.find((field) => field.name === '🎁 Daily Rewards').value, /снова/);
  assert.match(data.fields.find((field) => field.name === '🏅 Достижения').value, /Первый Daily/);
  assert.equal(data.fields.find((field) => field.name === '🎭 Роли · 1').value, '<@&role-1>');
  assert.match(data.footer.text, /GreatTime/);
});

