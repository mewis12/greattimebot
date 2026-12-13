'use strict';

/**
 * Достижения и значки профиля.
 *
 * Все значения считаются из уже существующих XP/розыгрышей. Это намеренно
 * read-only слой: он не добавляет таблиц и не меняет текущую механику XP.
 */

const { EmbedBuilder } = require('discord.js');
const db = require('../../shared/db');

const MIDNIGHT = 0x9b7cff;

const CATALOG = Object.freeze([
  {
    id: 'first_daily', category: 'Ежедневные награды', name: 'Первый Daily', description: 'Забрать первую ежедневную награду', target: 1,
    value: (ctx) => ctx.stats.dailyCount
  },
  {
    id: 'daily_streak_7', category: 'Ежедневные награды', name: 'Серия 7 дней', description: 'Забирать Daily семь дней подряд', target: 7,
    value: (ctx) => ctx.dailyStreak
  },
  {
    id: 'daily_streak_30', category: 'Ежедневные награды', name: 'Железная дисциплина', description: 'Не прерывать серию Daily 30 дней', target: 30,
    value: (ctx) => ctx.dailyStreak
  },
  {
    id: 'daily_30', category: 'Ежедневные награды', name: 'Ежедневный ритуал', description: 'Получить 30 ежедневных наград', target: 30,
    value: (ctx) => ctx.stats.dailyCount
  },
  {
    id: 'daily_100', category: 'Ежедневные награды', name: 'Календарь закрыт', description: 'Получить 100 ежедневных наград', target: 100,
    value: (ctx) => ctx.stats.dailyCount
  },
  {
    id: 'level_10', category: 'XP и уровни', name: 'Новый уровень', description: 'Достичь 10 уровня', target: 10,
    value: (ctx) => ctx.level
  },
  {
    id: 'level_50', category: 'XP и уровни', name: 'Опытный игрок', description: 'Достичь 50 уровня', target: 50,
    value: (ctx) => ctx.level
  },
  {
    id: 'level_100', category: 'XP и уровни', name: 'Предел достигнут', description: 'Достичь максимального 100 уровня', target: 100,
    value: (ctx) => ctx.level
  },
  {
    id: 'xp_10000', category: 'XP и уровни', name: 'Ветеран XP', description: 'Набрать 10 000 XP', target: 10_000,
    value: (ctx) => ctx.xp
  },
  {
    id: 'xp_50000', category: 'XP и уровни', name: 'Мастер XP', description: 'Набрать 50 000 XP', target: 50_000,
    value: (ctx) => ctx.xp
  },
  {
    id: 'xp_100000', category: 'XP и уровни', name: 'Легенда XP', description: 'Набрать 100 000 XP', target: 100_000,
    value: (ctx) => ctx.xp
  },
  {
    id: 'xp_1000000', category: 'XP и уровни', name: 'Миллионер XP', description: 'Набрать 1 000 000 XP', target: 1_000_000,
    value: (ctx) => ctx.xp
  },
  {
    id: 'messages_100', category: 'Активность', name: 'Первый разговор', description: 'Получить XP за 100 сообщений', target: 100,
    value: (ctx) => ctx.stats.messageCount
  },
  {
    id: 'messages_1000', category: 'Активность', name: 'Постоянный участник', description: 'Получить XP за 1 000 сообщений', target: 1_000,
    value: (ctx) => ctx.stats.messageCount
  },
  {
    id: 'messages_5000', category: 'Активность', name: 'Голос сообщества', description: 'Получить XP за 5 000 сообщений', target: 5_000,
    value: (ctx) => ctx.stats.messageCount
  },
  {
    id: 'messages_10000', category: 'Активность', name: 'Летописец', description: 'Получить XP за 10 000 сообщений', target: 10_000,
    value: (ctx) => ctx.stats.messageCount
  },
  {
    id: 'voice_60', category: 'Голос', name: 'Голосовой ветеран', description: 'Провести час в активном голосовом канале', target: 60,
    value: (ctx) => ctx.stats.voiceMinutes
  },
  {
    id: 'voice_300', category: 'Голос', name: 'Своя частота', description: 'Провести 5 часов в голосовом канале', target: 300,
    value: (ctx) => ctx.stats.voiceMinutes
  },
  {
    id: 'voice_1200', category: 'Голос', name: 'Голосовой житель', description: 'Провести 20 часов в голосовом канале', target: 1_200,
    value: (ctx) => ctx.stats.voiceMinutes
  },
  {
    id: 'voice_6000', category: 'Голос', name: 'Радиостанция', description: 'Провести 100 часов в голосовом канале', target: 6_000,
    value: (ctx) => ctx.stats.voiceMinutes
  },
  {
    id: 'giveaway_winner', category: 'Розыгрыши', name: 'Победитель', description: 'Победить хотя бы в одном розыгрыше', target: 1,
    value: (ctx) => ctx.stats.giveawayWins
  },
  {
    id: 'giveaway_3', category: 'Розыгрыши', name: 'Удача на твоей стороне', description: 'Победить в 3 розыгрышах', target: 3,
    value: (ctx) => ctx.stats.giveawayWins
  },
  {
    id: 'giveaway_10', category: 'Розыгрыши', name: 'Главный везунчик', description: 'Победить в 10 розыгрышах', target: 10,
    value: (ctx) => ctx.stats.giveawayWins
  }
]);

function safeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
}

/** Текущая серия: между успешными Daily допускается не больше 48 часов. */
function calculateDailyStreak(timestamps, now = Date.now(), cooldownHours = 24) {
  const sorted = [...new Set((timestamps || []).map(Number).filter(Number.isFinite))]
    .sort((a, b) => b - a);
  if (!sorted.length) return 0;
  const allowedGap = Math.max(48 * 60 * 60 * 1000, safeNumber(cooldownHours || 24) * 2 * 60 * 60 * 1000);
  if (now - sorted[0] > allowedGap) return 0;
  let streak = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i - 1] - sorted[i] > allowedGap) break;
    streak++;
  }
  return streak;
}

async function getProfile(guildId, userId, { settings, xp = 0, level, now = Date.now(), stats } = {}) {
  const source = stats || await db.getAchievementStats(guildId, userId);
  const normalized = {
    dailyCount: safeNumber(source?.dailyCount),
    messageCount: safeNumber(source?.messageCount),
    voiceMinutes: safeNumber(source?.voiceMinutes),
    giveawayWins: safeNumber(source?.giveawayWins),
    dailyTimestamps: Array.isArray(source?.dailyTimestamps) ? source.dailyTimestamps : []
  };
  const currentXp = safeNumber(xp);
  const currentLevel = level == null ? db.xpToLevel(currentXp) : safeNumber(level);
  const dailyStreak = calculateDailyStreak(
    normalized.dailyTimestamps,
    now,
    settings?.xp?.daily?.cooldownHours || 24
  );
  const context = { stats: normalized, xp: currentXp, level: currentLevel, dailyStreak };
  const achievements = CATALOG.map((achievement) => {
    const current = safeNumber(achievement.value(context));
    return {
      ...achievement,
      current,
      unlocked: current >= achievement.target
    };
  });
  return {
    achievements,
    unlocked: achievements.filter((achievement) => achievement.unlocked),
    count: achievements.filter((achievement) => achievement.unlocked).length,
    total: achievements.length,
    stats: normalized,
    dailyStreak,
    xp: currentXp,
    level: currentLevel
  };
}

function progressText(achievement) {
  const current = Math.min(achievement.target, achievement.current);
  return `${current.toLocaleString('ru-RU')} / ${achievement.target.toLocaleString('ru-RU')}`;
}

function profileField(profile) {
  if (!profile || !Array.isArray(profile.achievements)) {
    return { name: 'Достижения', value: 'Пока нет данных', inline: false };
  }
  const unlocked = profile.unlocked || [];
  const lines = unlocked.length
    ? unlocked.slice(0, 6).map((achievement) => `✓ **${achievement.name}**`).join('\n')
    : 'Пока нет открытых достижений. Начни с `!daily`.';
  const extra = unlocked.length > 6 ? `\n+ ещё **${unlocked.length - 6}**` : '';
  return {
    name: 'Достижения',
    value: `${lines}${extra}\n\nПолучено: **${profile.count} из ${profile.total}**`,
    inline: false
  };
}

function groupAchievements(items) {
  const groups = new Map();
  for (const achievement of items) {
    if (!groups.has(achievement.category)) groups.set(achievement.category, []);
    groups.get(achievement.category).push(achievement);
  }
  return groups;
}

function buildAchievementsEmbed(user, profile) {
  const displayName = user.globalName || user.username || user.tag || user.id;
  const avatar = typeof user.displayAvatarURL === 'function' ? user.displayAvatarURL({ size: 256 }) : null;
  const items = profile?.achievements || CATALOG;
  const embed = new EmbedBuilder()
    .setColor(MIDNIGHT)
    .setTitle(`Достижения · ${displayName}`)
    .setDescription(`Открыто **${profile?.count || 0} из ${profile?.total || CATALOG.length}**\nПродолжай накапливать XP — верхнего лимита для XP нет.`)
    .setFooter({ text: 'GreatTime • Midnight' })
    .setTimestamp();
  for (const [category, categoryItems] of groupAchievements(items)) {
    const value = categoryItems
      .map((achievement) => `${achievement.unlocked ? '✓' : '○'} **${achievement.name}**  ·  ${progressText(achievement)}`)
      .join('\n');
    embed.addFields({ name: category, value, inline: category !== 'XP и уровни' });
  }
  const author = { name: 'GreatTime • Достижения' };
  if (avatar) author.iconURL = avatar;
  embed.setAuthor(author);
  if (avatar) embed.setThumbnail(avatar);
  return embed;
}

module.exports = {
  CATALOG,
  calculateDailyStreak,
  getProfile,
  profileField,
  buildAchievementsEmbed,
  progressText
};

