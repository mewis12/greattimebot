'use strict';

/** Подробная карточка участника: аккаунт, роли, XP/уровень/ранг, наказания, права. */

const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const db = require('../../shared/db');
const achievements = require('./achievements');

const KEY_PERMS = [
  [PermissionFlagsBits.Administrator, 'Администратор'],
  [PermissionFlagsBits.ManageGuild, 'Управление сервером'],
  [PermissionFlagsBits.ManageRoles, 'Роли'],
  [PermissionFlagsBits.ManageChannels, 'Каналы'],
  [PermissionFlagsBits.BanMembers, 'Баны'],
  [PermissionFlagsBits.KickMembers, 'Кики'],
  [PermissionFlagsBits.ModerateMembers, 'Тайм-ауты'],
  [PermissionFlagsBits.ManageMessages, 'Сообщения']
];

const MIDNIGHT = 0x9b7cff;

function progressBar(progress, size = 12) {
  const ratio = Math.max(0, Math.min(1, Number(progress) || 0));
  const filled = Math.round(ratio * size);
  return `${'▰'.repeat(filled)}${'▱'.repeat(size - filled)}`;
}

function dailyLine(row, settings, now = Date.now()) {
  const daily = settings?.xp?.daily;
  if (!daily || daily.enabled === false) return '⏸️ отключены на сервере';
  const cooldownMs = Math.max(1, Number(daily.cooldownHours || 24)) * 3600 * 1000;
  const claimedAt = Number(row?.daily_claimed_at || 0);
  const nextAt = claimedAt + cooldownMs;
  return claimedAt && nextAt > now
    ? `⏳ снова <t:${Math.floor(nextAt / 1000)}:R>`
    : '✅ доступна сейчас';
}

function accountLine(user, member) {
  const created = `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`;
  const joined = member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : '—';
  return `Создан ${created}\nНа сервере с ${joined}`;
}

async function buildUserEmbed(guild, user) {
  const member = await guild.members.fetch(user.id).catch(() => null);
  const settings = await db.getSettings(guild.id);
  db.setXpFormula(settings.xp.levelBaseXp, settings.xp.levelExponent);

  const [rankInfo, warns, history] = await Promise.all([
    db.getXpRank(guild.id, user.id),
    db.getWarnings(guild.id, user.id),
    db.getModHistory(guild.id, user.id, 100)
  ]);

  // Считаем наказания по типам.
  const counts = {};
  for (const h of history) counts[h.type] = (counts[h.type] || 0) + 1;

  const xp = Number(rankInfo.xp || 0);
  const level = db.xpToLevel(xp);
  const maxLevel = level >= db.MAX_LEVEL;
  const achievementProfile = await achievements.getProfile(guild.id, user.id, {
    settings,
    xp,
    level
  }).catch((error) => {
    console.error('[userinfo] achievements:', error.message);
    return null;
  });
  const currentAt = db.levelToXp(level);
  const nextAt = maxLevel ? currentAt : db.levelToXp(level + 1);
  const span = Math.max(1, nextAt - currentAt);
  const progress = maxLevel ? 1 : Math.max(0, Math.min(1, (xp - currentAt) / span));
  const levelProgress = maxLevel
    ? `${progressBar(1)} **максимальный уровень**`
    : `${progressBar(progress)} ${Math.round(progress * 100)}%`;
  const displayName = member?.displayName || user.globalName || user.username || user.tag;
  const tag = user.tag || user.username || user.id;

  const embed = new EmbedBuilder()
    .setColor(member?.displayColor || MIDNIGHT)
    .setAuthor({ name: 'ПРОФИЛЬ УЧАСТНИКА', iconURL: user.displayAvatarURL() })
    .setTitle(displayName)
    .setDescription(`**${tag}** · ${user.bot ? '🤖 Discord-бот' : '👤 Участник'}\n` + '`' + user.id + '`')
    .setThumbnail(user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: '📊 Уровень', value: `**${level}** · **${xp.toLocaleString('ru-RU')} XP**\n${levelProgress}`, inline: false },
      { name: '🏆 Позиция', value: `**#${rankInfo.rank}**\nиз участников с XP`, inline: true },
      { name: '🎁 Daily Rewards', value: dailyLine(rankInfo, settings), inline: true },
      { name: '📅 Аккаунт', value: accountLine(user, member), inline: true },
      achievements.profileField(achievementProfile)
    );

  if (member) {
    embed.addFields({
      name: '🧩 На сервере',
      value: `Ник: **${member.nickname || displayName}**\nБуст: ${member.premiumSince ? `с <t:${Math.floor(member.premiumSinceTimestamp / 1000)}:R>` : 'нет'}`,
      inline: true
    });
  }

  // Наказания.
  const punish = [
    `⚠️ Варны: **${warns.length}**`,
    `🔨 Баны: **${counts.ban || 0}**`,
    `🔇 Муты: **${counts.mute || 0}**`,
    `👢 Кики: **${counts.kick || 0}**`
  ].join(' · ');
  embed.addFields({ name: '🛡️ Наказания', value: punish, inline: false });

  if (member) {
    const roles = member.roles.cache.filter((r) => r.id !== guild.id).sort((a, b) => b.position - a.position);
    const roleMentions = roles.map((r) => `<@&${r.id}>`);
    const visibleRoles = roleMentions.slice(0, 18).join(' ') || '—';
    const extraRoles = roleMentions.length > 18 ? `\n+ ещё **${roleMentions.length - 18}**` : '';
    embed.addFields(
      { name: `🎭 Роли · ${roles.size}`, value: `${visibleRoles}${extraRoles}`, inline: false },
      { name: '🥇 Высшая роль', value: member.roles.highest.id !== guild.id ? `<@&${member.roles.highest.id}>` : '—', inline: true }
    );
    const perms = KEY_PERMS.filter(([flag]) => member.permissions.has(flag)).map(([, label]) => label);
    embed.addFields({ name: '🔑 Ключевые права', value: perms.length ? perms.join(' · ') : 'Нет специальных прав', inline: false });
  }

  return embed.setFooter({ text: `GreatTime • профиль на ${guild.name}` }).setTimestamp();
}

module.exports = { buildUserEmbed };

