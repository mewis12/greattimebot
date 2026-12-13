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
    id: 'first_daily', icon: '🎁', name: 'Первый Daily', description: 'Забрать первую ежедневную награду', target: 1,
    value: (ctx) => ctx.stats.dailyCount
  },
  {
    id: 'daily_streak_7', icon: '🔥', name: 'Серия 7 дней', description: 'Забирать Daily семь дней подряд', target: 7,
    value: (ctx) => ctx.dailyStreak
  },
  {
    id: 'daily_30', icon: '🌙', name: 'Ежедневный ритуал', description: 'Получить 30 ежедневных наград', target: 30,
    value: (ctx) => ctx.stats.dailyCount
  },
  {
    id: 'level_10', icon: '⭐', name: 'Новый уровень', description: 'Достичь 10 уровня', target: 10,
    value: (ctx) => ctx.level
  },
  {
    id: 'xp_10000', icon: '💜', name: 'Ветеран XP', description: 'Набрать 10 000 XP', target: 10_000,
    value: (ctx) => ctx.xp
  },
  {
    id: 'messages_100', icon: '💬', name: 'Болтун', description: 'Получить XP за 100 сообщений', target: 100,
    value: (ctx) => ctx.stats.messageCount
  },
  {
    id: 'voice_60', icon: '🎙️', name: 'Голосовой ветеран', description: 'Провести час в активном голосовом канале', target: 60,
    value: (ctx) => ctx.stats.voiceMinutes
  },
  {
    id: 'giveaway_winner', icon: '🎉', name: 'Победитель', description: 'Победить хотя бы в одном розыгрыше', target: 1,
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
    return { name: '🏅 Достижения', value: 'Пока нет данных', inline: false };
  }
  const unlocked = profile.unlocked || [];
  const lines = unlocked.length
    ? unlocked.slice(0, 6).map((achievement) => `${achievement.icon} **${achievement.name}**`).join('\n')
    : 'Пока нет открытых значков — начни с `!daily`.';
  const extra = unlocked.length > 6 ? `\n+ ещё **${unlocked.length - 6}**` : '';
  return {
    name: '🏅 Достижения',
    value: `${lines}${extra}\n\nПолучено: **${profile.count} из ${profile.total}**`,
    inline: false
  };
}

function buildAchievementsEmbed(user, profile) {
  const displayName = user.globalName || user.username || user.tag || user.id;
  const avatar = typeof user.displayAvatarURL === 'function' ? user.displayAvatarURL({ size: 256 }) : null;
  const lines = (profile?.achievements || CATALOG).map((achievement) => {
    const status = achievement.unlocked ? '✅' : '🔒';
    return `${status} ${achievement.icon} **${achievement.name}** — ${achievement.description}\n└ Прогресс: **${progressText(achievement)}**`;
  });
  const embed = new EmbedBuilder()
    .setColor(MIDNIGHT)
    .setTitle(`🏅 Достижения ${displayName}`)
    .setDescription(`Открыто **${profile?.count || 0} из ${profile?.total || CATALOG.length}** значков.\n\n${lines.join('\n')}`.slice(0, 4096))
    .setFooter({ text: 'GreatTime • Midnight' })
    .setTimestamp();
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

