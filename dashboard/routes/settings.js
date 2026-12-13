'use strict';

/**
 * Роуты настроек одного сервера. req.guild, req.settings, req.botPresent
 * подготовлены middleware в server.js. Данные пишутся в общую БД.
 */

const express = require('express');
const router = express.Router({ mergeParams: true });
// Express 4 не передаёт rejected Promise в error middleware автоматически.
// Оборачиваем все маршруты, чтобы ошибки API не превращались в unhandled rejection.
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
  const original = router[method].bind(router);
  router[method] = (path, ...handlers) => original(path, ...handlers.map((handler) => handler.length >= 4 ? handler : asyncRoute(handler)));
}
const db = require('../../shared/db');
const discord = require('../discord');
const { parseDuration } = require('../../shared/duration');

const bool = (v) => v === 'on' || v === 'true' || v === true;
const lines = (v) => (v || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const boundedInt = (v, min, max, fallback) => {
  const n = Number.parseInt(v, 10);
  return Number.isSafeInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const DAILY_DEFAULTS = Object.freeze({ enabled: true, minXp: 500, maxXp: 1500, cooldownHours: 24 });

const { loadOverview, loadMembers } = require('../overview');

router.get('/overview', async (req, res, next) => {
  try {
    const overview = await loadOverview(req.guild.id, req.botPresent);
    res.render('overview', { ...overview, botPresent: req.botPresent, settings: req.settings });
  } catch (error) {
    next(error);
  }
});

// ---- Страница модулей ----
router.get('/', async (req, res, next) => {
  try {
    const [reactionRoles, whitelist, customCommands, backups, giveaways, members] = await Promise.all([
      db.listReactionRoles(req.guild.id),
      db.whitelistList(req.guild.id),
      db.listCustomCommands(req.guild.id),
      db.listBackups(req.guild.id, 20),
      db.listGuildGiveaways(req.guild.id, true),
      loadMembers(req.guild.id, req.botPresent)
    ]);
    res.render('guild', {
      guild: req.guild,
      settings: req.settings,
      saved: req.query.saved,
      botPresent: req.botPresent,
      reactionRoles,
      whitelist,
      customCommands,
      backups,
      giveaways,
      members
    });
  } catch (error) {
    next(error);
  }
});

// ---- Общее (префикс) ----
router.post('/general', async (req, res) => {
  const prefix = (req.body.prefix || '!').trim().slice(0, 5) || '!';
  await db.updateSettings(req.guild.id, { prefix });
  res.redirect(`/dashboard/${req.guild.id}?saved=general#general`);
});

// ---- Розыгрыши ----
router.post('/giveaways/create', async (req, res) => {
  const b = req.body;
  const ms = parseDuration(b.duration);
  const endsAt = ms != null ? Date.now() + ms : Date.parse(b.duration);
  const prize = (b.prize || '').trim();
  if (!prize || !endsAt || endsAt <= Date.now()) return res.redirect(`/dashboard/${req.guild.id}?saved=gw_error#giveaways`);
  await db.createGiveaway({
    guild_id: req.guild.id, channel_id: (b.channelId || '').replace(/\D/g, ''), message_id: null,
    prize, winners: Math.max(1, parseInt(b.winners, 10) || 1), ends_at: endsAt,
    requirement: (b.requirement || '').trim() || null,
    required_roles: lines(b.required_roles).map((x) => x.replace(/\D/g, '')).filter(Boolean),
    excluded_roles: lines(b.excluded_roles).map((x) => x.replace(/\D/g, '')).filter(Boolean),
    host_id: req.session.user ? req.session.user.id : null
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=giveaway#giveaways`);
});
router.post('/giveaways/action', async (req, res) => {
  const id = parseInt(req.body.id, 10);
  const action = ['end', 'cancel', 'reroll'].includes(req.body.action) ? req.body.action : null;
  if (!Number.isNaN(id) && action) await db.setGiveawayAction(req.guild.id, id, action);
  res.redirect(`/dashboard/${req.guild.id}?saved=giveaway_action#giveaways`);
});

// ---- Модерация + автомод (+ тексты сообщений) ----
router.post('/moderation', async (req, res) => {
  const b = req.body;
  await db.updateSettings(req.guild.id, {
    moderation: {
      enabled: bool(b.mod_enabled),
      logChannelId: b.logChannelId || null,
      muteRoleId: b.muteRoleId || null,
      dmOnPunish: bool(b.dmOnPunish),
      banDm: b.banDm || '',
      kickDm: b.kickDm || '',
      warnDm: b.warnDm || '',
      muteDm: b.muteDm || ''
    },
    automod: {
      enabled: bool(b.automod_enabled),
      blockedWords: lines(b.blockedWords),
      blockInvites: bool(b.blockInvites),
      blockLinks: bool(b.blockLinks),
      maxMentions: parseInt(b.maxMentions, 10) || 0,
      punishment: b.punishment || 'delete',
      noticeMessage: b.noticeMessage || '',
      ignoreRoleIds: lines(b.am_ignoreRoles),
      ignoreChannelIds: lines(b.am_ignoreChannels),
      exempt: {
        words: lines(b.am_exempt_words),
        invites: lines(b.am_exempt_invites),
        links: lines(b.am_exempt_links),
        mentions: lines(b.am_exempt_mentions)
      }
    }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=moderation#moderation`);
});

// ---- Приветствия / прощания ----
router.post('/welcome', async (req, res) => {
  const b = req.body;
  await db.updateSettings(req.guild.id, {
    welcome: {
      enabled: bool(b.welcome_enabled),
      channelId: b.welcomeChannelId || null,
      message: b.welcomeMessage || '',
      dmMessage: b.dmMessage ? b.dmMessage : null
    },
    goodbye: {
      enabled: bool(b.goodbye_enabled),
      channelId: b.goodbyeChannelId || null,
      message: b.goodbyeMessage || ''
    }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=welcome#welcome`);
});

// ---- Автороли ----
router.post('/autorole', async (req, res) => {
  const b = req.body;
  await db.updateSettings(req.guild.id, {
    autorole: { enabled: bool(b.autorole_enabled), roleIds: lines(b.roleIds) }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=autorole#autorole`);
});

// ---- Connection Roles ----
router.post('/connectionroles', async (req, res) => {
  const b = req.body;
  const parents = arr(b.conn_parent);
  const childrenBlocks = arr(b.conn_children);
  const connectionRoles = [];
  for (let i = 0; i < parents.length; i++) {
    const parentId = (parents[i] || '').replace(/\D/g, '');
    const childIds = lines(childrenBlocks[i]).map((x) => x.replace(/\D/g, '')).filter(Boolean);
    if (parentId && childIds.length) connectionRoles.push({ parentId, childIds });
  }
  await db.updateSettings(req.guild.id, { connectionRoles });
  res.redirect(`/dashboard/${req.guild.id}?saved=connectionroles#connectionroles`);
});

// ---- Sticky Roles ----
router.post('/stickyroles', async (req, res) => {
  const b = req.body;
  await db.updateSettings(req.guild.id, {
    stickyRoles: { enabled: bool(b.sticky_enabled), roleIds: lines(b.sticky_roleIds) }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=stickyroles#stickyroles`);
});

// ---- Логирование ----
const LOG_EVENTS = [
  'messageDelete', 'messageEdit', 'memberJoin', 'memberLeave',
  'channelCreate', 'channelDelete', 'channelUpdate',
  'roleCreate', 'roleDelete', 'roleUpdate',
  'memberBan', 'memberUnban', 'memberKick', 'memberRole', 'webhookUpdate', 'guildUpdate',
  'voice', 'ticketOpen', 'ticketClose'
];
const LOG_CATEGORIES = ['messages', 'members', 'roles', 'voice', 'moderation', 'tickets', 'server'];
router.post('/logging', async (req, res) => {
  const b = req.body;
  const events = {};
  for (const key of LOG_EVENTS) events[key] = bool(b['ev_' + key]);
  const channels = {};
  for (const cat of LOG_CATEGORIES) channels[cat] = (b['ch_' + cat] || '').trim() || null;
  await db.updateSettings(req.guild.id, {
    logging: { enabled: bool(b.logging_enabled), channelId: b.logChannelId || null, channels, events }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=logging#logging`);
});

// ---- XP / уровни ----
router.post('/xp', async (req, res) => {
  const b = req.body;
  if (b.daily_reset === '1') {
    await db.updateSettings(req.guild.id, { xp: { daily: { ...DAILY_DEFAULTS } } });
    return res.redirect(`/dashboard/${req.guild.id}?saved=xp#xp`);
  }
  // Роли-награды: параллельные массивы lvl_level[], lvl_role[] (выдать), lvl_remove[] (снять).
  const levels = arr(b.lvl_level);
  const roleIds = arr(b.lvl_role);
  const removeIds = arr(b.lvl_remove);
  const levelRoles = [];
  for (let i = 0; i < levels.length; i++) {
    const lv = parseInt(levels[i], 10);
    const rid = (roleIds[i] || '').trim();
    const rem = (removeIds[i] || '').trim();
    if (!Number.isNaN(lv) && (rid || rem)) levelRoles.push({ level: lv, roleId: rid || null, removeRoleId: rem || null });
  }
  let daily;
  const minXp = Number(b.dailyMinXp);
  const maxXp = Number(b.dailyMaxXp);
  const cooldownHours = Number(b.dailyCooldownHours);
  const valid = Number.isSafeInteger(minXp) && minXp > 0 && minXp <= 1000000000 &&
    Number.isSafeInteger(maxXp) && maxXp >= minXp && maxXp <= 1000000000 &&
    Number.isFinite(cooldownHours) && cooldownHours > 0 && cooldownHours <= 720;
  if (!valid) return res.redirect(`/dashboard/${req.guild.id}?saved=xp_error#xp`);
  daily = { enabled: bool(b.daily_enabled), minXp, maxXp, cooldownHours };
  await db.updateSettings(req.guild.id, {
    xp: {
      enabled: bool(b.xp_enabled),
      perMessage: parseInt(b.perMessage, 10) || 0,
      messageCooldownSec: parseInt(b.messageCooldownSec, 10) || 0,
      perVoiceMinute: parseInt(b.perVoiceMinute, 10) || 0,
      announceLevelUp: bool(b.announceLevelUp),
      levelUpChannelId: b.levelUpChannelId || null,
      levelUpMessage: b.levelUpMessage || '',
      levelBaseXp: parseInt(b.levelBaseXp, 10) || 100,
      levelExponent: parseFloat(b.levelExponent) || 2,
      levelRoles,
      daily
    }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=xp#xp`);
});

// ---- Anti-Crash ----
router.post('/anticrash', async (req, res) => {
  const b = req.body;
  const protectKeys = ['channelCreate', 'channelDelete', 'channelUpdate', 'roleCreate', 'roleDelete', 'roleUpdate', 'guildUpdate',
    'webhookDelete', 'webhookUpdate', 'memberKick', 'memberBanAdd', 'memberPrune', 'memberRoleUpdate', 'botAdd'];
  const protect = {};
  for (const k of protectKeys) protect[k] = bool(b['p_' + k]);
  const limitKeys = ['channelCreate', 'channelDelete', 'roleCreate', 'roleDelete', 'memberKick', 'memberBanAdd',
    'memberPrune', 'webhookDelete', 'webhookUpdate', 'memberRoleUpdate', 'botAdd'];
  const limits = {};
  for (const k of limitKeys) {
    limits[k] = {
      count: boundedInt(b['lim_' + k + '_count'], 1, 100, 3),
      windowSec: boundedInt(b['lim_' + k + '_window'], 5, 3600, 30)
    };
  }
  const punishment = ['timeout', 'kick', 'ban'].includes(b.punishment) ? b.punishment : 'timeout';
  await db.updateSettings(req.guild.id, {
    anticrash: {
      enabled: bool(b.anticrash_enabled),
      logChannelId: b.ac_logChannelId || null,
      autoRestore: bool(b.autoRestore),
      stripRoles: bool(b.stripRoles),
      alertOwner: bool(b.alertOwner),
      alertWhitelist: bool(b.alertWhitelist),
      exemptStaffRoles: bool(b.exemptStaffRoles),
      punishment,
      punishTimeoutHours: boundedInt(b.punishTimeoutHours, 0, 672, 3),
      whitelistRoleIds: lines(b.whitelistRoleIds).filter((id) => /^\d{17,20}$/.test(id)).slice(0, 100),
      protect,
      limits
    }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=anticrash#anticrash`);
});

// ---- Backup: настройки ----
router.post('/backup', async (req, res) => {
  const b = req.body;
  await db.updateSettings(req.guild.id, {
    backup: {
      enabled: bool(b.backup_enabled),
      intervalSec: Math.max(30, parseInt(b.intervalSec, 10) || 60),
      keep: Math.max(1, parseInt(b.keep, 10) || 20)
    }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=backup#backup`);
});

// ---- Backup: создать снимок прямо из панели (через бот-токен) ----
router.post('/backup/create', async (req, res) => {
  try {
    const snap = await discord.buildSnapshot(req.guild.id, req.guild.name);
    await db.saveBackup(req.guild.id, snap, 'manual', req.settings.backup.keep || 20);
    res.redirect(`/dashboard/${req.guild.id}?saved=backup_created#backup`);
  } catch (err) {
    console.error('[dashboard] backup create:', err.message);
    res.redirect(`/dashboard/${req.guild.id}?saved=backup_error#backup`);
  }
});
router.post('/backup/delete', async (req, res) => {
  const id = parseInt(req.body.id, 10);
  if (!Number.isNaN(id)) await db.deleteBackup(req.guild.id, id);
  res.redirect(`/dashboard/${req.guild.id}?saved=backup_deleted#backup`);
});

// ---- Стафф-роли ----
router.post('/staff', async (req, res) => {
  const b = req.body;
  const mode = ['either', 'roleOnly'].includes(b.mode) ? b.mode : 'either';
  // Правила роль→команда→кулдаун: параллельные массивы cr_role[], cr_cmd[], cr_sec[].
  const crRoles = arr(b.cr_role);
  const crCmds = arr(b.cr_cmd);
  const crSecs = arr(b.cr_sec);
  const commandRules = [];
  for (let i = 0; i < crRoles.length; i++) {
    const roleId = (crRoles[i] || '').trim();
    const command = (crCmds[i] || '').trim();
    const seconds = Math.max(0, parseInt(crSecs[i], 10) || 0);
    if (roleId && command) commandRules.push({ roleId, command, seconds });
  }
  await db.updateSettings(req.guild.id, {
    staff: {
      roleIds: lines(b.roleIds),
      mode,
      commandChannels: lines(b.commandChannels),
      cooldownSec: Math.max(0, parseInt(b.cooldownSec, 10) || 0),
      commandRules
    }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=staff#staff`);
});

// ---- Тексты ответов бота ----
router.post('/messages', async (req, res) => {
  const b = req.body;
  await db.updateSettings(req.guild.id, {
    messages: {
      noPermission: b.noPermission || '',
      adminOnly: b.adminOnly || '',
      commandError: b.commandError || ''
    }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=messages#messages`);
});

// ---- Whitelist Anti-Crash (add / remove) ----
router.post('/whitelist/add', async (req, res) => {
  const id = (req.body.userId || '').replace(/\D/g, '');
  if (id) await db.whitelistAdd(req.guild.id, id, 'dashboard');
  res.redirect(`/dashboard/${req.guild.id}?saved=whitelist#anticrash`);
});
router.post('/whitelist/remove', async (req, res) => {
  const id = (req.body.userId || '').replace(/\D/g, '');
  if (id) await db.whitelistRemove(req.guild.id, id);
  res.redirect(`/dashboard/${req.guild.id}?saved=whitelist#anticrash`);
});

// ---- Тикеты (+ тексты) ----
router.post('/tickets', async (req, res) => {
  const b = req.body;
  // Типы обращений: параллельные массивы ty_label[], ty_emoji[], ty_desc[], ty_msg[].
  const labels = arr(b.ty_label);
  const emojis = arr(b.ty_emoji);
  const descs = arr(b.ty_desc);
  const msgs = arr(b.ty_msg);
  const types = [];
  for (let i = 0; i < labels.length; i++) {
    const label = (labels[i] || '').trim();
    if (!label) continue;
    types.push({
      label: label.slice(0, 100),
      emoji: (emojis[i] || '').trim() || null,
      description: (descs[i] || '').trim().slice(0, 100) || null,
      message: (msgs[i] || '').trim() || 'Спасибо за обращение! Опишите проблему.'
    });
  }
  await db.updateSettings(req.guild.id, {
    tickets: {
      enabled: bool(b.tickets_enabled),
      categoryId: b.categoryId || null,
      supportRoleId: b.supportRoleId || null,
      panelChannelId: b.panelChannelId || null,
      panelTitle: b.panelTitle || '',
      panelDescription: b.panelDescription || '',
      panelButtonLabel: b.panelButtonLabel || 'Открыть тикет',
      selectPlaceholder: b.selectPlaceholder || 'Выберите тип обращения',
      welcomeMessage: b.ticketMessage || '',
      closeMessage: b.closeMessage || '',
      types
    }
  });
  res.redirect(`/dashboard/${req.guild.id}?saved=tickets#tickets`);
});

// ---- Счётчики-статистика ----
const COUNTER_LABELS = { members: 'Участников', humans: 'Людей', bots: 'Ботов', boosts: 'Бустов', channels: 'Каналов', roles: 'Ролей' };
router.post('/counters/create', async (req, res) => {
  const type = COUNTER_LABELS[req.body.type] ? req.body.type : 'members';
  const template = (req.body.template || '').trim() || '🧡・{label}: {count}';
  try {
    const counts = await discord.getGuildCounts(req.guild.id);
    const val = (type === 'members' || type === 'humans') ? counts.members : (type === 'boosts' ? counts.boosts : 0);
    const name = template.replace(/\{count\}/g, val).replace(/\{label\}/g, COUNTER_LABELS[type]);
    const ch = await discord.createVoiceChannel(req.guild.id, name);
    const settings = await db.getSettings(req.guild.id);
    const channels = [...((settings.counters && settings.counters.channels) || []), { id: ch.id, type, template }];
    await db.updateSettings(req.guild.id, { counters: { channels } });
    res.redirect(`/dashboard/${req.guild.id}?saved=counter#counters`);
  } catch (err) {
    console.error('[dashboard] counter create:', err.message);
    res.redirect(`/dashboard/${req.guild.id}?saved=counter_error#counters`);
  }
});
router.post('/counters/delete', async (req, res) => {
  const id = (req.body.id || '').replace(/\D/g, '');
  const settings = await db.getSettings(req.guild.id);
  const configured = (settings.counters && settings.counters.channels) || [];
  // Никогда не удаляем произвольный канал по одному лишь ID из формы.
  if (!id || !configured.some((c) => c.id === id) || !(await discord.assertChannelInGuild(req.guild.id, id))) {
    return res.redirect(`/dashboard/${req.guild.id}?saved=counter_error#counters`);
  }
  const channels = configured.filter((c) => c.id !== id);
  await db.updateSettings(req.guild.id, { counters: { channels } });
  await discord.deleteChannel(req.guild.id, id);
  res.redirect(`/dashboard/${req.guild.id}?saved=counter_deleted#counters`);
});

// ---- Отправка сообщения через вебхук ----
router.post('/webhook-send', async (req, res) => {
  const b = req.body;
  const channelId = (b.channelId || '').replace(/\D/g, '');
  const content = (b.content || '').trim();
  if (!channelId || !content) return res.redirect(`/dashboard/${req.guild.id}?saved=wh_error#webhook`);
  try {
    if (!(await discord.assertChannelInGuild(req.guild.id, channelId))) throw new Error('Канал не принадлежит выбранному серверу.');
    let avatar;
    if (b.avatar) {
      const parsed = new URL(String(b.avatar).trim());
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) throw new Error('URL аватара должен быть HTTPS.');
      avatar = parsed.toString().slice(0, 2048);
    }
    const payload = { username: (b.name || '').trim().slice(0, 80) || undefined, avatar_url: avatar };
    if (b.asEmbed === 'on') payload.embeds = [{ description: content.slice(0, 4000), color: 0xe21d18, title: (b.title || '').trim() || undefined }];
    else payload.content = content.slice(0, 2000);
    await discord.sendWebhookMessage(req.guild.id, channelId, payload);
    res.redirect(`/dashboard/${req.guild.id}?saved=webhook#webhook`);
  } catch (err) {
    console.error('[dashboard] webhook-send:', err.message);
    res.redirect(`/dashboard/${req.guild.id}?saved=wh_error#webhook`);
  }
});

// ---- Reaction roles: создать панель (бот постит сообщение и вешает реакции) ----
router.post('/reactionroles', async (req, res) => {
  const b = req.body;
  const channelId = (b.channelId || '').replace(/\D/g, '');
  const message = String(b.message || 'Выбери роль реакцией ниже').slice(0, 4000);
  const maxRoles = Math.max(0, parseInt(b.maxRoles, 10) || 0);
  const emojis = arr(b.emoji);
  const roles = arr(b.role);

  const pairs = [];
  for (let i = 0; i < emojis.length; i++) {
    const e = (emojis[i] || '').trim();
    const r = (roles[i] || '').replace(/\D/g, '');
    if (e && r) pairs.push({ emoji: e, role: r });
  }

  if (!channelId || !pairs.length) {
    return res.redirect(`/dashboard/${req.guild.id}?saved=rr_error#reactionroles`);
  }

  try {
    if (!(await discord.assertChannelInGuild(req.guild.id, channelId))) throw new Error('Канал не принадлежит выбранному серверу.');
    const roleIds = pairs.map((p) => p.role.replace(/\D/g, ''));
    if (!(await discord.assertRolesManageable(req.guild.id, roleIds))) throw new Error('Одна из ролей не найдена или находится выше роли бота.');
    const listText = pairs.map((p) => `${p.emoji} — <@&${p.role}>`).join('\n');
    const msg = await discord.postMessage(channelId, {
      embeds: [{ title: 'Роли по реакции', description: `${message}\n\n${listText}`, color: 0x5865f2 }]
    });
    for (const p of pairs) {
      const pe = discord.parseEmoji(p.emoji);
      await discord.addReaction(channelId, msg.id, pe.reaction);
      await db.addReactionRole(req.guild.id, msg.id, pe.key, p.role, maxRoles);
      await new Promise((r) => setTimeout(r, 300)); // мягко к rate-limit
    }
    res.redirect(`/dashboard/${req.guild.id}?saved=reactionroles#reactionroles`);
  } catch (err) {
    console.error('[dashboard] reactionroles:', err.message);
    res.status(500).send('Не удалось создать панель ролей: ' + err.message + '. Проверь ID канала и права бота.');
  }
});

// ---- Кастомные команды ----
router.post('/customcommands/add', async (req, res) => {
  const name = (req.body.name || '').trim().toLowerCase();
  const response = (req.body.response || '').trim();
  if (name && response && /^[a-zа-я0-9_-]{1,32}$/i.test(name)) {
    await db.addCustomCommand(req.guild.id, name, response, req.session.user ? req.session.user.id : 'dashboard');
  }
  res.redirect(`/dashboard/${req.guild.id}?saved=customcommands#customcommands`);
});
router.post('/customcommands/delete', async (req, res) => {
  if (req.body.name) await db.removeCustomCommand(req.guild.id, req.body.name);
  res.redirect(`/dashboard/${req.guild.id}?saved=cc_deleted#customcommands`);
});

// ---- Reaction roles: удалить одну привязку ----
router.post('/reactionroles/delete', async (req, res) => {
  if (req.body.id) {
    const id = Number.parseInt(req.body.id, 10);
    const ownRows = await db.listReactionRoles(req.guild.id);
    if (Number.isSafeInteger(id) && ownRows.some((row) => Number(row.id) === id)) await db.deleteReactionRole(req.guild.id, id);
  }
  res.redirect(`/dashboard/${req.guild.id}?saved=rr_deleted#reactionroles`);
});

module.exports = router;
