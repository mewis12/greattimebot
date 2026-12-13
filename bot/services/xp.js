'use strict';

/**
 * XP-сервис: единая логика начисления опыта, уровней и наград.
 * Используется и префикс-, и slash-командами, и автоматической выдачей.
 */

const { EmbedBuilder } = require('discord.js');
const db = require('../../shared/db');
const { stylePayload } = require('./messages');

// Антиспам-кулдаун за сообщения: guildId:userId -> timestamp последнего начисления.
const messageCooldowns = new Map();
const xpLocks = new Map();

const MIDNIGHT = 0x9b7cff;

function progressBar(progress, size = 12) {
  const ratio = Math.max(0, Math.min(1, Number(progress) || 0));
  const filled = Math.round(ratio * size);
  return `${'▰'.repeat(filled)}${'▱'.repeat(size - filled)}`;
}

/** Единый красивый Embed XP для prefix- и slash-команд. */
function buildXpEmbed(user, row, settings) {
  applyFormula(settings);
  const xp = Number(row.xp || 0);
  const level = db.xpToLevel(xp);
  const currentAt = db.levelToXp(level);
  const maxLevel = level >= db.MAX_LEVEL;
  const nextAt = maxLevel ? currentAt : db.levelToXp(level + 1);
  const progress = maxLevel ? 1 : Math.max(0, Math.min(1, (xp - currentAt) / Math.max(1, nextAt - currentAt)));
  const rank = Number(row.rank || 0);
  const embed = new EmbedBuilder()
    .setColor(MIDNIGHT)
    .setAuthor({ name: 'XP-ПРОФИЛЬ', iconURL: user.displayAvatarURL() })
    .setTitle(`Уровень ${level}`)
    .setDescription(`<@${user.id}>\n${progressBar(progress)} ${maxLevel ? '**максимальный уровень**' : `${Math.round(progress * 100)}% до следующего уровня`}`)
    .setThumbnail(user.displayAvatarURL({ size: 128 }))
    .addFields(
      { name: '⚡ Опыт', value: `**${xp.toLocaleString('ru-RU')} XP**`, inline: true },
      { name: '📈 До уровня', value: maxLevel ? '**Максимальный уровень**' : `**${Math.max(0, nextAt - xp).toLocaleString('ru-RU')} XP**`, inline: true },
      { name: '🏆 Рейтинг', value: rank > 0 ? `**#${rank}**` : '—', inline: true }
    )
    .setFooter({ text: 'GreatTime • XP и уровни' })
    .setTimestamp();
  return embed;
}

/** Синхронизирует формулу уровней в db с настройками сервера (перед любой записью XP). */
function applyFormula(settings) {
  db.setXpFormula(settings.xp.levelBaseXp, settings.xp.levelExponent);
}

/**
 * Изменить XP на delta. Возвращает { row, leveledUp, oldLevel, newLevel }.
 * Не рассылает уведомления — это делает вызывающий (нужен member/канал).
 */
async function changeXp(guild, settings, userId, delta, reason, actorId) {
  return withXpLock(guild.id, userId, async () => {
    applyFormula(settings);
    const before = await db.getXp(guild.id, userId);
    const oldLevel = db.xpToLevel(Number(before.xp || 0));
    const row = await db.addXpDelta(guild.id, userId, delta, reason, actorId);
    const newLevel = row.level;
    return { row, oldLevel, newLevel, leveledUp: newLevel > oldLevel };
  });
}

/** Полностью заменить XP. */
async function setXp(guild, settings, userId, value, reason, actorId) {
  return withXpLock(guild.id, userId, async () => {
    applyFormula(settings);
    const before = await db.getXp(guild.id, userId);
    const oldLevel = db.xpToLevel(Number(before.xp || 0));
    const row = await db.setXpValue(guild.id, userId, value, reason, actorId);
    return { row, oldLevel, newLevel: row.level, leveledUp: row.level > oldLevel };
  });
}

async function withXpLock(guildId, userId, fn) {
  const key = `${guildId}:${userId}`;
  const previous = xpLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  const queued = previous.then(() => current);
  xpLocks.set(key, queued);
  await previous;
  try { return await fn(); } finally {
    release();
    if (xpLocks.get(key) === queued) xpLocks.delete(key);
  }
}

/**
 * Применить награды за все уровни <= newLevel: выдать roleId и снять removeRoleId.
 * Обрабатываем по возрастанию уровня, чтобы снятие на старших уровнях перекрывало
 * выдачу на младших (напр. на 10 снять роль, выданную на 5).
 */
async function grantLevelRoles(guild, settings, member, newLevel) {
  const rewards = (settings.xp.levelRoles || [])
    .filter((r) => r && r.level <= newLevel)
    .sort((a, b) => a.level - b.level);
  for (const r of rewards) {
    const role = r.roleId ? guild.roles.cache.get(r.roleId) : null;
    const botMember = guild.members.me;
    if (role && !role.managed && botMember && role.position < botMember.roles.highest.position && !member.roles.cache.has(r.roleId)) {
      await member.roles.add(role, `Награда за уровень ${r.level}`).catch(() => {});
    }
    if (r.removeRoleId && guild.roles.cache.has(r.removeRoleId) && member.roles.cache.has(r.removeRoleId)) {
      await member.roles.remove(r.removeRoleId, `Снятие роли на уровне ${r.level}`).catch(() => {});
    }
  }
}

/** Объявить о повышении уровня (если включено) и выдать роли. */
async function announceLevelUp(guild, settings, member, channel, newLevel) {
  await grantLevelRoles(guild, settings, member, newLevel).catch(() => {});
  if (!settings.xp.announceLevelUp) return;
  const text = String(settings.xp.levelUpMessage || '🎉 {user}, ты достиг {level} уровня!')
    .replace(/\{user\}/g, `${member}`)
    .replace(/\{username\}/g, member.user.username)
    .replace(/\{level\}/g, String(newLevel));
  const target = settings.xp.levelUpChannelId
    ? guild.channels.cache.get(settings.xp.levelUpChannelId)
    : channel;
  if (target && target.isTextBased?.()) {
    target.send({
      ...stylePayload(text, { kind: 'success', title: `Новый уровень · ${newLevel}` }),
      allowedMentions: { users: [member.id], repliedUser: false }
    }).catch(() => {});
  }
}

/** Обработчик сообщения: начисляет XP с учётом кулдауна. */
async function handleMessage(message, settings) {
  if (!settings.xp.enabled) return;
  const key = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  const last = messageCooldowns.get(key) || 0;
  const cooldownMs = (settings.xp.messageCooldownSec || 60) * 1000;
  if (now - last < cooldownMs) return;
  messageCooldowns.set(key, now);
  if (messageCooldowns.size > 50_000) {
    for (const [oldKey, timestamp] of messageCooldowns) if (now - timestamp > cooldownMs * 2) messageCooldowns.delete(oldKey);
  }

  const res = await changeXp(message.guild, settings, message.author.id, settings.xp.perMessage || 10, 'message');
  if (res.leveledUp && message.member) {
    await announceLevelUp(message.guild, settings, message.member, message.channel, res.newLevel);
  }
}

/**
 * Периодическое начисление XP за голосовые каналы.
 * Запускается раз в минуту; награждает всех подключённых (не боты, не в AFK,
 * не одни в канале — чтобы не фармить в одиночку).
 */
async function tickVoiceXp(client) {
  for (const guild of client.guilds.cache.values()) {
    let settings;
    try {
      settings = await db.getSettings(guild.id);
    } catch { continue; }
    if (!settings.xp.enabled || !settings.xp.perVoiceMinute) continue;

    for (const channel of guild.channels.cache.values()) {
      if (!channel.isVoiceBased?.() || channel.id === guild.afkChannelId) continue;
      const humans = channel.members.filter((m) => !m.user.bot);
      if (humans.size < 2) continue; // нужно минимум двое, иначе не считаем
      for (const member of humans.values()) {
        if (member.voice.selfMute || member.voice.selfDeaf) continue; // молчунов не награждаем
        const res = await changeXp(guild, settings, member.id, settings.xp.perVoiceMinute, 'voice');
        if (res.leveledUp) {
          await announceLevelUp(guild, settings, member, channel, res.newLevel);
        }
      }
    }
  }
}

/** Запускает фоновый цикл голосового XP. Возвращает timer (для остановки). */
function startVoiceXp(client) {
  return setInterval(() => {
    tickVoiceXp(client).catch((e) => console.error('[xp] voice tick:', e.message));
  }, 60 * 1000);
}

module.exports = { changeXp, setXp, handleMessage, startVoiceXp, tickVoiceXp, announceLevelUp, grantLevelRoles, buildXpEmbed };

