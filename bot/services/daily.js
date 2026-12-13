'use strict';

const { EmbedBuilder } = require('discord.js');
const db = require('../../shared/db');

const DEFAULT_DAILY = Object.freeze({
  enabled: true,
  minXp: 500,
  maxXp: 1500,
  cooldownHours: 24
});

function dailySettings(settings) {
  const source = settings?.xp?.daily || {};
  const minValue = Number(source.minXp);
  const maxValue = Number(source.maxXp);
  const minXp = Number.isSafeInteger(minValue) && minValue > 0 ? minValue : DEFAULT_DAILY.minXp;
  const maxXp = Number.isSafeInteger(maxValue) && maxValue >= minXp ? maxValue : Math.max(minXp, DEFAULT_DAILY.maxXp);
  const cooldownHours = Number(source.cooldownHours);
  return {
    enabled: source.enabled !== false,
    minXp,
    maxXp,
    cooldownHours: Number.isFinite(cooldownHours) && cooldownHours > 0 ? cooldownHours : DEFAULT_DAILY.cooldownHours
  };
}

/** Равномерно выбирает любое целое число в закрытом диапазоне [min, max]. */
function randomReward(min, max, random = Math.random) {
  const low = Math.ceil(Number(min));
  const high = Math.floor(Number(max));
  if (!Number.isFinite(low) || !Number.isFinite(high) || high < low) throw new RangeError('Некорректный диапазон Daily Rewards');
  return low + Math.floor(random() * (high - low + 1));
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('ru-RU');
}

function formatRemaining(ms) {
  let seconds = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
  const days = Math.floor(seconds / 86400); seconds %= 86400;
  const hours = Math.floor(seconds / 3600); seconds %= 3600;
  const minutes = Math.floor(seconds / 60); seconds %= 60;
  const parts = [];
  if (days) parts.push(`${days} д`);
  if (hours || days) parts.push(`${hours} ч`);
  if (minutes || hours || days) parts.push(`${minutes} мин`);
  parts.push(`${seconds} сек`);
  return parts.join(' ');
}

async function claim(guild, settings, userId, reward, nowMs = Date.now()) {
  const cfg = dailySettings(settings);
  const cooldownMs = Math.round(cfg.cooldownHours * 60 * 60 * 1000);
  const row = await db.claimDailyReward(
    guild.id,
    userId,
    reward,
    cooldownMs,
    settings.xp.levelBaseXp,
    settings.xp.levelExponent,
    nowMs
  );
  const claimedAt = Number(row.claimed_at || row.last_claimed_at || 0);
  const nextClaimAt = Number(row.next_claim_at || (claimedAt ? claimedAt + cooldownMs : 0));
  return {
    claimed: Boolean(row.claimed),
    reward: Number(reward),
    oldXp: Number(row.old_xp || 0),
    oldLevel: Math.min(db.MAX_LEVEL, Number(row.old_level || 0)),
    xp: Number(row.xp || 0),
    level: Math.min(db.MAX_LEVEL, Number(row.level || 0)),
    claimedAt,
    nextClaimAt,
    remainingMs: Math.max(0, nextClaimAt - nowMs),
    cooldownMs
  };
}

function avatarUrl(user) {
  try { return user.displayAvatarURL({ size: 128 }); } catch { return undefined; }
}

function successEmbed(user, result) {
  const embed = new EmbedBuilder()
    .setColor(0x57f287)
    .setAuthor({ name: user.tag || user.username || 'Пользователь', iconURL: avatarUrl(user) })
    .setTitle('🎁 Ежедневная награда')
    .setDescription(`<@${user.id}>, ты успешно получил ежедневную награду!`)
    .addFields(
      { name: '⚡ Получено опыта', value: `+${formatNumber(result.reward)} XP`, inline: true },
      { name: '📊 Всего опыта', value: `${formatNumber(result.xp)} XP`, inline: true },
      { name: '🏆 Текущий уровень', value: `${formatNumber(result.level)}`, inline: true },
      { name: '🕒 Следующая награда', value: `<t:${Math.floor(result.nextClaimAt / 1000)}:R>`, inline: false }
    )
    .setFooter({ text: 'GreatTime • Daily Rewards' });
  return embed;
}

function cooldownEmbed(user, result) {
  return new EmbedBuilder()
    .setColor(0xf59e0b)
    .setAuthor({ name: user.tag || user.username || 'Пользователь', iconURL: avatarUrl(user) })
    .setTitle('⏳ Награда пока недоступна')
    .setDescription(`<@${user.id}>, ты уже получил свою ежедневную награду.`)
    .addFields({
      name: 'Следующая награда',
      value: `Будет доступна через **${formatRemaining(result.remainingMs)}** — <t:${Math.floor(result.nextClaimAt / 1000)}:R>`
    })
    .setFooter({ text: 'GreatTime • Daily Rewards' });
}

module.exports = {
  DEFAULT_DAILY,
  dailySettings,
  randomReward,
  formatNumber,
  formatRemaining,
  claim,
  successEmbed,
  cooldownEmbed
};

