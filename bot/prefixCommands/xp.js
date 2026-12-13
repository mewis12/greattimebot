'use strict';

const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const db = require('../../shared/db');
const xpService = require('../services/xp');
const daily = require('../services/daily');
const achievements = require('../services/achievements');
const { fetchUser } = require('../../shared/resolve');

// Не запускаем несколько сетевых запросов для одной пары сервер/пользователь
// одновременно. Межпроцессную гонку дополнительно закрывает Postgres-функция.
const dailyInFlight = new Set();

module.exports = [
  {
    name: 'daily',
    description: 'Получить ежедневную награду XP',
    async run(ctx) {
      const config = daily.dailySettings(ctx.settings);
      if (!config.enabled) return ctx.error('Ежедневные награды отключены в настройках сервера.');

      const key = `${ctx.guild.id}:${ctx.author.id}`;
      if (dailyInFlight.has(key)) return;
      dailyInFlight.add(key);
      try {
        const reward = daily.randomReward(config.minXp, config.maxXp);
        const result = await daily.claim(ctx.guild, ctx.settings, ctx.author.id, reward);
        const allowedMentions = { users: [ctx.author.id], repliedUser: false };
        if (!result.claimed) {
          return ctx.reply({ embeds: [daily.cooldownEmbed(ctx.author, result)], allowedMentions });
        }

        if (result.level > result.oldLevel && ctx.member) {
          await xpService.announceLevelUp(ctx.guild, ctx.settings, ctx.member, ctx.channel, result.level);
        }
        return ctx.reply({ embeds: [daily.successEmbed(ctx.author, result)], allowedMentions });
      } finally {
        dailyInFlight.delete(key);
      }
    }
  },
  {
    name: 'xp',
    aliases: ['rank', 'level'],
    description: 'Показать свой XP или XP пользователя',
    async run(ctx) {
      const target = ctx.args[0] ? await fetchUser(ctx.client, ctx.args[0]) : ctx.author;
      if (!target) return ctx.error('Пользователь не найден. Укажи упоминание или ID.');
      const row = await db.getXpRank(ctx.guild.id, target.id);
      await ctx.reply({ embeds: [xpService.buildXpEmbed(target, row, ctx.settings)] });
    }
  },
  {
    name: 'achievements',
    aliases: ['ach', 'badges'],
    description: 'Показать достижения и прогресс значков',
    cooldownSec: 5,
    async run(ctx) {
      const target = ctx.args[0] ? await fetchUser(ctx.client, ctx.args[0]) : ctx.author;
      if (!target) return ctx.error('Пользователь не найден. Укажи упоминание или ID.');
      db.setXpFormula(ctx.settings.xp.levelBaseXp, ctx.settings.xp.levelExponent);
      const row = await db.getXpRank(ctx.guild.id, target.id);
      const profile = await achievements.getProfile(ctx.guild.id, target.id, {
        settings: ctx.settings,
        xp: row.xp,
        level: db.xpToLevel(Number(row.xp || 0))
      });
      await ctx.reply({ embeds: [achievements.buildAchievementsEmbed(target, profile)] });
    }
  },
  {
    name: 'leaderxp',
    aliases: ['leaderboard', 'top', 'topxp'],
    description: 'Топ пользователей по XP',
    async run(ctx) {
      const top = await db.topXp(ctx.guild.id, 10);
      if (!top.length) return ctx.reply('Пока никто не набрал XP.');
      const lines = top.map((r, i) => {
        const medal = ['🥇', '🥈', '🥉'][i] || `${i + 1}.`;
        return `${medal} <@${r.user_id}> — **${r.xp}** XP (ур. ${r.level})`;
      });
      const embed = new EmbedBuilder().setColor(0xf1c40f).setTitle('🏆 Топ по XP').setDescription(lines.join('\n'));
      await ctx.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    }
  },
  {
    name: 'setxp',
    description: 'Полностью заменить XP пользователю (админ)',
    permission: PermissionFlagsBits.ManageGuild,
    strictPermission: true,
    async run(ctx) {
      const target = ctx.args[0] ? await fetchUser(ctx.client, ctx.args[0]) : null;
      const value = parseInt(ctx.args[1], 10);
      if (!target || Number.isNaN(value)) return ctx.error('Использование: `!setxp @user 5000`');
      const res = await xpService.setXp(ctx.guild, ctx.settings, target.id, value, 'setxp', ctx.author.id);
      await ctx.reply(`✅ XP пользователя ${target.tag} теперь **${res.row.xp}** (ур. ${res.row.level}).`);
    }
  },
  {
    name: 'addxp',
    description: 'Добавить XP пользователю (админ)',
    permission: PermissionFlagsBits.ManageGuild,
    strictPermission: true,
    async run(ctx) {
      const target = ctx.args[0] ? await fetchUser(ctx.client, ctx.args[0]) : null;
      const amount = parseInt(ctx.args[1], 10);
      if (!target || Number.isNaN(amount)) return ctx.error('Использование: `!addxp @user 300`');
      const res = await xpService.changeXp(ctx.guild, ctx.settings, target.id, Math.abs(amount), 'addxp', ctx.author.id);
      const member = await ctx.guild.members.fetch(target.id).catch(() => null);
      if (res.leveledUp && member) await xpService.announceLevelUp(ctx.guild, ctx.settings, member, ctx.channel, res.newLevel);
      await ctx.reply(`✅ Добавлено **${Math.abs(amount)}** XP. Теперь у ${target.tag}: **${res.row.xp}** (ур. ${res.row.level}).`);
    }
  },
  {
    name: 'removexp',
    aliases: ['remxp'],
    description: 'Убрать XP у пользователя (админ)',
    permission: PermissionFlagsBits.ManageGuild,
    strictPermission: true,
    async run(ctx) {
      const target = ctx.args[0] ? await fetchUser(ctx.client, ctx.args[0]) : null;
      const amount = parseInt(ctx.args[1], 10);
      if (!target || Number.isNaN(amount)) return ctx.error('Использование: `!removexp @user 300`');
      const res = await xpService.changeXp(ctx.guild, ctx.settings, target.id, -Math.abs(amount), 'removexp', ctx.author.id);
      await ctx.reply(`✅ Снято **${Math.abs(amount)}** XP. Теперь у ${target.tag}: **${res.row.xp}** (ур. ${res.row.level}).`);
    }
  }
];

