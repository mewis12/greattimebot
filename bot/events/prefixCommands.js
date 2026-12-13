'use strict';

/**
 * Диспетчер префикс-команд (!xp, !ban, !whitelist ...).
 * Работает параллельно со slash-командами — те же сервисы под капотом.
 * Автомод сидит в отдельном messageCreate-обработчике; события не мешают друг другу.
 */

const { PermissionFlagsBits } = require('discord.js');
const db = require('../../shared/db');
const { makePrefixContext } = require('../prefixCommands/_context');
const xpService = require('../services/xp');
const staff = require('../services/staff');
const { fill } = require('../../shared/text');
const { stylePayload } = require('../services/messages');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.guild || message.author.bot) return;

    const settings = await db.getSettings(message.guild.id);
    const prefix = settings.prefix || '!';
    const isDailyCommand = message.content.startsWith(prefix) &&
      (message.content.slice(prefix.length).trim().split(/\s+/)[0] || '').toLowerCase() === 'daily';

    // Daily обновляет XP атомарно в Postgres. Не запускаем параллельно обычное
    // начисление за это же сообщение, иначе старый read→write путь мог бы
    // перезаписать результат ежедневной награды.
    if (!isDailyCommand) {
      xpService.handleMessage(message, settings).catch((e) => console.error('[xp] message:', e.message));
    }

    if (!client.prefixCommands || client.prefixCommands.size === 0) return;

    if (!message.content.startsWith(prefix)) return;

    const parts = message.content.slice(prefix.length).trim().split(/\s+/);
    const name = (parts.shift() || '').toLowerCase();
    if (!name) return;

    const command = client.prefixCommands.get(name);
    if (!command) {
      // Не встроенная команда — может это кастомная команда сервера.
      const custom = await db.getCustomCommand(message.guild.id, name);
      if (custom) {
        const text = fill(custom.response, {
          user: `<@${message.author.id}>`, mention: `<@${message.author.id}>`,
          username: message.author.username, server: message.guild.name,
          count: message.guild.memberCount
        });
        message.channel.send({
          ...stylePayload(text.slice(0, 2000), { title: `Команда ${prefix}${name}` }),
          allowedMentions: { parse: ['users'] }
        }).catch(() => {});
      }
      return;
    }

    const msg = settings.messages || {};
    if (command.cooldownSec) {
      const remain = staff.publicCooldownRemaining(message.member, command.name, command.cooldownSec);
      if (remain > 0) return message.channel.send(stylePayload(`⏳ Подожди **${remain} сек** перед повтором.`, { kind: 'warning' })).catch(() => {});
      staff.markPublicCooldown(message.member, command.name);
    }
    // Проверки для стафф-команд: права, разрешённый канал, кулдаун.
    if (command.permission || command.adminOnly) {
      if (command.strictPermission && command.permission &&
          message.member.id !== message.guild.ownerId &&
          !message.member.permissions.has(command.permission)) {
        return message.channel.send(stylePayload('⛔ Для этой операции нужно реальное Discord-разрешение.', { kind: 'error' })).catch(() => {});
      }
      if (!staff.passes(message.member, settings, command.permission || null, !!command.adminOnly, command.name)) {
        const text = command.adminOnly
          ? (msg.adminOnly || '⛔ Команда только для администраторов.')
          : (msg.noPermission || '⛔ Недостаточно прав для этой команды.');
        return message.channel.send(stylePayload(text, { kind: 'error' })).catch(() => {});
      }
      // Люди из whitelist используют стафф-команды везде и без кулдауна.
      const whitelisted = await staff.isWhitelisted(message.guild, settings, message.member);
      if (!whitelisted) {
        if (!staff.channelAllowed(message.member, settings, message.channel.id)) {
          const chans = (settings.staff.commandChannels || []).map((c) => `<#${c}>`).join(', ');
          return message.channel.send(stylePayload(`⛔ Стафф-команды работают только в: ${chans}`, { kind: 'error' })).catch(() => {});
        }
        const remain = staff.cooldownRemaining(message.member, settings, command.name);
        if (remain > 0) return message.channel.send(stylePayload(`⏳ Подожди **${remain} сек** перед повторным использованием.`, { kind: 'warning' })).catch(() => {});
        staff.markCooldown(message.member, command.name);
      }
    }

    const ctx = makePrefixContext(message, parts, settings);
    try {
      await command.run(ctx);
    } catch (err) {
      console.error(`[prefix] Ошибка команды ${name}:`, err);
      message.channel.send(stylePayload(msg.commandError || '⚠️ Произошла ошибка при выполнении команды.', { kind: 'error' })).catch(() => {});
    }
  }
};
