'use strict';

/**
 * Роутер взаимодействий: slash-команды + кнопки (тикеты).
 */

const {
  ChannelType, PermissionFlagsBits,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder
} = require('discord.js');
const db = require('../../shared/db');
const staff = require('../services/staff');
const ticketlog = require('../services/ticketlog');
const giveaways = require('../services/giveaways');
const { stylePayload } = require('../services/messages');
const ticketLocks = new Map();

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;

      // Стафф-гейт: для команд с ограничением по правам проверяем стафф-роли.
      if (interaction.inGuild()) {
        let dmp = null;
        try { dmp = command.data.toJSON().default_member_permissions; } catch { /* нет ограничения */ }
        if (command.cooldownSec) {
          const remain = staff.publicCooldownRemaining(interaction.member, interaction.commandName, command.cooldownSec);
          if (remain > 0) return interaction.reply(stylePayload({ content: `⏳ Подожди ${remain} сек перед повтором.`, ephemeral: true })).catch(() => {});
          staff.markPublicCooldown(interaction.member, interaction.commandName);
        }
        if (dmp) {
          const settings = await db.getSettings(interaction.guild.id);
          if (command.strictPermission && interaction.user.id !== interaction.guild.ownerId &&
              !interaction.member.permissions.has(BigInt(dmp))) {
            return interaction.reply(stylePayload({ content: '⛔ Для этой операции нужно реальное Discord-разрешение.', ephemeral: true })).catch(() => {});
          }
          if (!staff.passes(interaction.member, settings, BigInt(dmp), false, interaction.commandName)) {
            return interaction.reply(stylePayload({ content: settings.messages.noPermission || '⛔ Недостаточно прав для этой команды.', ephemeral: true })).catch(() => {});
          }
          // Люди из whitelist используют стафф-команды везде и без кулдауна.
          const whitelisted = await staff.isWhitelisted(interaction.guild, settings, interaction.member);
          if (!whitelisted) {
            if (!staff.channelAllowed(interaction.member, settings, interaction.channelId)) {
              const chans = (settings.staff.commandChannels || []).map((c) => `<#${c}>`).join(', ');
              return interaction.reply(stylePayload({ content: `⛔ Стафф-команды работают только в: ${chans}`, ephemeral: true })).catch(() => {});
            }
            const remain = staff.cooldownRemaining(interaction.member, settings, interaction.commandName);
            if (remain > 0) return interaction.reply(stylePayload({ content: `⏳ Подожди ${remain} сек перед повторным использованием.`, ephemeral: true })).catch(() => {});
            staff.markCooldown(interaction.member, interaction.commandName);
          }
        }
      }

      try {
        // Передаём команде прокси: все короткие text/content-ответы автоматически
        // получают единый Midnight Embed, а сложные embeds остаются без изменений.
        const styledInteraction = Object.create(interaction);
        styledInteraction.reply = (payload) => interaction.reply(stylePayload(payload));
        styledInteraction.followUp = (payload) => interaction.followUp(stylePayload(payload));
        styledInteraction.editReply = (payload) => interaction.editReply(stylePayload(payload));
        await command.execute(styledInteraction);
      } catch (err) {
        console.error(`[bot] Ошибка команды ${interaction.commandName}:`, err);
        const payload = stylePayload({ content: '⚠️ Произошла ошибка при выполнении команды.', ephemeral: true });
        if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
        else await interaction.reply(payload).catch(() => {});
      }
      return;
    }

    if (interaction.isButton()) {
      if (interaction.customId === 'ticket_create') return openTicket(interaction, {});
      if (interaction.customId === 'ticket_close') return closeTicket(interaction);
      if (interaction.customId === 'gw_enter') return giveawayEntry(interaction);
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'ticket_type') {
      return openTicket(interaction, { typeIndex: parseInt(interaction.values[0], 10) });
    }
  }
};

async function openTicket(interaction, opts = {}) {
  const guild = interaction.guild;
  const lockKey = `${guild.id}:${interaction.user.id}`;
  if (ticketLocks.has(lockKey)) {
    return interaction.reply(stylePayload({ content: '⏳ Тикет уже создаётся, подожди немного.', ephemeral: true }));
  }
  let release;
  const lock = new Promise((resolve) => { release = resolve; });
  ticketLocks.set(lockKey, lock);
  try {
  const settings = await db.getSettings(guild.id);
  const cfg = settings.tickets;

  // Выбранный тип обращения (если панель — меню).
  const type = (opts.typeIndex != null && cfg.types) ? cfg.types[opts.typeIndex] : null;
  const welcomeMessage = (type && type.message) || cfg.welcomeMessage;
  const typeLabel = type ? type.label : null;

  const existing = await db.findOpenTicket(guild.id, interaction.user.id);
  if (existing) {
    return interaction.reply(stylePayload({ content: `У тебя уже есть открытый тикет: <#${existing.channel_id}>`, ephemeral: true }));
  }

  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }
  ];
  if (cfg.supportRoleId) {
    overwrites.push({ id: cfg.supportRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
  }

  const baseName = typeLabel ? `${typeLabel}-${interaction.user.username}` : `ticket-${interaction.user.username}`;
  const channel = await guild.channels.create({
    name: baseName.toLowerCase().replace(/[^a-zа-я0-9-]+/gi, '-').slice(0, 90),
    type: ChannelType.GuildText,
    parent: cfg.categoryId || undefined,
    permissionOverwrites: overwrites
  }).catch((e) => { console.error('[bot] ticket create:', e.message); return null; });

  if (!channel) {
    return interaction.reply(stylePayload({ content: 'Не удалось создать тикет-канал. Проверь права бота (Управление каналами) и категорию.', ephemeral: true }));
  }

  await db.openTicket(guild.id, channel.id, interaction.user.id);
  ticketlog.logOpen(guild, settings, interaction.user, channel);

  const closeRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_close').setLabel('Закрыть тикет').setStyle(ButtonStyle.Danger).setEmoji('🔒')
  );
  const embed = new EmbedBuilder()
    .setTitle(typeLabel ? `Тикет: ${typeLabel}` : 'Тикет открыт')
    .setDescription(welcomeMessage).setColor(0x5865f2);

  await channel.send({
    content: `${interaction.user}${cfg.supportRoleId ? ` <@&${cfg.supportRoleId}>` : ''}`,
    embeds: [embed],
    components: [closeRow]
  });

  await interaction.reply(stylePayload({ content: `Тикет создан: ${channel}`, ephemeral: true }));
  } finally {
    release();
    if (ticketLocks.get(lockKey) === lock) ticketLocks.delete(lockKey);
  }
}

async function giveawayEntry(interaction) {
  const g = await db.getGiveawayByMessage(interaction.message.id);
  if (!g || g.ended || g.cancelled || Number(g.ends_at) <= Date.now()) {
    return interaction.reply(stylePayload({ content: 'Этот розыгрыш уже завершён.', ephemeral: true }));
  }
  const elig = giveaways.checkEligibility(g, interaction.member);
  if (!elig.ok) return interaction.reply(stylePayload({ content: '⛔ ' + elig.reason, ephemeral: true }));
  const added = await db.addGiveawayEntry(g.id, interaction.user.id);
  if (!added) return interaction.reply(stylePayload({ content: 'Ты уже участвуешь 🎉', ephemeral: true }));
  await interaction.reply(stylePayload({ content: '✅ Ты в игре! Удачи 🍀', ephemeral: true }));
  giveaways.refreshCount(interaction.client, g).catch(() => {});
}

async function closeTicket(interaction) {
  const channel = interaction.channel;
  const settings = await db.getSettings(interaction.guild.id);
  await db.closeTicket(channel.id);
  ticketlog.logClose(interaction.guild, settings, interaction.user, channel);
  await interaction.reply(stylePayload({ content: settings.tickets.closeMessage || 'Тикет закрывается через 5 секунд...' }));
  setTimeout(() => channel.delete().catch(() => {}), 5000);
}
