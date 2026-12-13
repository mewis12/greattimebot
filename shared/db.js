'use strict';

/**
 * Общий слой доступа к данным на Supabase (Postgres).
 * Подключают И бот, И дашборд — оба ходят в одну базу с service_role ключом.
 * Все функции АСИНХРОННЫЕ (Promise) — вызывай с await.
 */

const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('[db] Не заданы SUPABASE_URL / SUPABASE_SERVICE_KEY в .env');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

// XP продолжает накапливаться после достижения этого значения, но уровень
// и награды всегда остаются на максимальном уровне.
const MAX_LEVEL = 100;

/** Дефолтные настройки одного сервера. Именно эту форму читают модули бота. */
function defaultSettings() {
  return {
    prefix: '!',
    moderation: {
      enabled: true,
      logChannelId: null,
      muteRoleId: null,
      dmOnPunish: true,
      // Настраиваемые тексты ЛС-уведомлений. Плейсхолдеры: {server} {reason} {moderator} {duration}
      banDm: 'Тебя забанили на сервере {server}. Причина: {reason}',
      kickDm: 'Тебя кикнули с сервера {server}. Причина: {reason}',
      warnDm: 'Тебе выдали предупреждение на {server}. Причина: {reason}',
      muteDm: 'Тебе выдали мьют на {server} ({duration}). Причина: {reason}'
    },
    automod: {
      enabled: false,
      blockedWords: [],
      blockInvites: false,
      blockLinks: false,
      maxMentions: 0,
      punishment: 'delete',
      // Текст короткого уведомления в канал. Плейсхолдеры: {user} {reason}
      noticeMessage: '{user}, сообщение удалено: {reason}.',
      // Исключения (whitelist). Глобальные + отдельно на каждый фильтр (ID ролей).
      ignoreRoleIds: [],     // роли, полностью исключённые из автомода
      ignoreChannelIds: [],  // каналы без автомода
      exempt: {
        words: [],           // роли-исключения для фильтра слов
        invites: [],         // роли-исключения для инвайтов
        links: [],           // роли-исключения для ссылок
        mentions: []         // роли-исключения для упоминаний
      }
    },
    welcome: {
      enabled: false,
      channelId: null,
      message: 'Добро пожаловать, {user}, на {server}! Теперь нас {count}.',
      dmMessage: null
    },
    goodbye: {
      enabled: false,
      channelId: null,
      message: '{username} покинул сервер. Нас осталось {count}.'
    },
    autorole: {
      enabled: false,
      roleIds: []
    },
    // Connection Roles: если у участника есть дочерняя роль — выдать родительскую.
    connectionRoles: [], // [{ parentId, childIds: [] }]
    // Sticky Roles: вернуть роли, если участник вышел и вошёл снова.
    stickyRoles: {
      enabled: false,
      roleIds: []  // пусто = запоминать все роли; иначе только эти
    },
    logging: {
      enabled: false,
      channelId: null,           // общий канал (fallback, если для категории не задан свой)
      // Отдельные каналы по категориям. Пусто → используется общий channelId.
      channels: {
        messages: null,          // удаление/редактирование сообщений
        members: null,           // входы/выходы участников
        roles: null,             // создание/удаление/изменение ролей
        voice: null,             // заход/выход/переход в голосовых
        moderation: null,        // баны/кики/разбаны (из аудита)
        tickets: null,           // открытие/закрытие тикетов
        server: null             // каналы/сервер/вебхуки
      },
      events: {
        messageDelete: true, messageEdit: true, memberJoin: true, memberLeave: true,
        channelCreate: true, channelDelete: true, channelUpdate: true,
        roleCreate: true, roleDelete: true, roleUpdate: true,
        memberBan: true, memberUnban: true, memberKick: true, memberRole: true,
        webhookUpdate: true, guildUpdate: true,
        voice: true, ticketOpen: true, ticketClose: true
      }
    },
    // XP / уровни. Все значения меняются через дашборд или !config.
    xp: {
      enabled: false,
      perMessage: 10,          // XP за сообщение
      messageCooldownSec: 60,  // не чаще раза в N секунд
      perVoiceMinute: 5,       // XP за минуту в голосовом
      levelUpMessage: '🎉 {user}, ты достиг {level} уровня!',
      levelUpChannelId: null,  // null = отвечать в тот же канал; иначе отдельный канал
      announceLevelUp: true,
      // Формула порога: xp, нужный для достижения уровня L = base * L^exponent.
      levelBaseXp: 100,
      levelExponent: 2,
      // Награды за уровни: [{ level: 5, roleId: 'выдать', removeRoleId: 'снять' }, ...]
      // roleId/removeRoleId — любой из них можно опустить (null).
      levelRoles: [],
      daily: {
        enabled: true,
        minXp: 500,
        maxXp: 1500,
        cooldownHours: 24
      }
    },
    // Anti-Crash — защита от рейда со стороны персонала.
    anticrash: {
      enabled: false,
      logChannelId: null,          // отдельный канал именно под Anti-Crash
      autoRestore: true,           // восстанавливать удалённое/изменённое
      punishment: 'timeout',       // что делать с нарушителем: timeout | kick | ban
      punishTimeoutHours: 3,       // длительность timeout (для режима timeout)
      stripRoles: true,            // снять все роли нарушителю
      alertOwner: true,            // писать владельцу сервера в ЛС при срабатывании
      alertWhitelist: true,        // писать всем из whitelist в ЛС при срабатывании
      exemptStaffRoles: false,     // считать стафф-роли доверенными (не трогать Anti-Crash'ем)
      // Дополнительные роли-исключения (кроме таблицы whitelist).
      whitelistRoleIds: [],
      // Какие действия отслеживать.
      protect: {
        channelDelete: true, channelUpdate: true,
        roleDelete: true, roleUpdate: true,
        channelCreate: true, roleCreate: true,
        guildUpdate: true,          // имя/иконка/баннер сервера
        webhookDelete: true, webhookUpdate: true,
        memberKick: true, memberBanAdd: true, memberPrune: true,
        memberRoleUpdate: true,     // выдача опасных ролей (Administrator и т.п.)
        botAdd: true                // добавление сторонних ботов
      },
      // Пороги: не более N действий за windowSec (даже для доверенных ролей — по TZ).
      // Срабатывание порога = наказание + попытка отката.
      limits: {
        channelDelete: { count: 3, windowSec: 30 },
        roleDelete: { count: 3, windowSec: 30 },
        channelCreate: { count: 3, windowSec: 30 },
        roleCreate: { count: 3, windowSec: 30 },
        memberKick: { count: 3, windowSec: 30 },
        memberBanAdd: { count: 3, windowSec: 30 },
        memberPrune: { count: 2, windowSec: 60 },
        webhookDelete: { count: 3, windowSec: 30 },
        webhookUpdate: { count: 5, windowSec: 30 },
        memberRoleUpdate: { count: 3, windowSec: 30 },
        botAdd: { count: 1, windowSec: 60 }
      }
    },
    // Стафф-роли: кто считается персоналом и имеет доступ к командам мод/настроек.
    // mode: 'either' (роль ИЛИ право Discord) | 'roleOnly' (только по роли).
    staff: {
      roleIds: [],
      mode: 'either',
      commandChannels: [],   // если не пусто — стафф-команды работают ТОЛЬКО в этих каналах
      cooldownSec: 0,        // общий кулдаун на стафф-команду (на пользователя, на команду)
      roleCooldowns: [],     // общий кулдаун по ролям (легаси): [{ roleId, seconds }]
      // Правила роль→команда: роль ограничена этими командами, у каждой свой кулдаун.
      commandRules: []       // [{ roleId, command, seconds }]
    },
    // Редактируемые тексты ответов бота (общие для команд). Placeholders: {user}
    messages: {
      noPermission: '⛔ Недостаточно прав для этой команды.',
      adminOnly: '⛔ Команда только для администраторов.',
      commandError: '⚠️ Произошла ошибка при выполнении команды.'
    },
    // Автоматический backup структуры сервера.
    backup: {
      enabled: false,
      intervalSec: 60,   // как часто снимать snapshot (30–60 по TZ)
      keep: 20           // сколько последних копий хранить
    },
    tickets: {
      enabled: false,
      categoryId: null,
      supportRoleId: null,
      panelChannelId: null,
      panelTitle: '🎫 Поддержка',
      panelDescription: 'Нажми на кнопку ниже, чтобы открыть тикет. Мы поможем!',
      panelButtonLabel: 'Открыть тикет',
      welcomeMessage: 'Спасибо за обращение! Опишите проблему, скоро ответим.',
      closeMessage: 'Тикет закрывается через 5 секунд...',
      // Типы обращений (меню выбора). Если пусто — обычная кнопка.
      selectPlaceholder: 'Выберите тип обращения',
      types: []  // [{ label, emoji, description, message }]
    },
    // Счётчики-статистика: голосовые каналы с авто-обновляемым названием.
    counters: {
      channels: []  // [{ id, type, template }] — type: members|humans|bots|boosts|channels|roles
    }
  };
}

/** Глубокое слияние: сохранённые значения поверх дефолтов. */
function mergeDeep(base, override) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  if (!override || typeof override !== 'object') return out;
  for (const key of Object.keys(override)) {
    const b = base ? base[key] : undefined;
    const o = override[key];
    if (o && typeof o === 'object' && !Array.isArray(o) && b && typeof b === 'object' && !Array.isArray(b)) {
      out[key] = mergeDeep(b, o);
    } else {
      out[key] = o;
    }
  }
  return out;
}

// ---- Настройки серверов ----
async function getSettings(guildId) {
  const { data, error } = await supabase
    .from('guild_settings').select('data').eq('guild_id', guildId).maybeSingle();
  if (error) console.error('[db] getSettings:', error.message);
  const stored = data && data.data ? data.data : {};
  return mergeDeep(defaultSettings(), stored);
}

async function saveSettings(guildId, settings) {
  const { error } = await supabase
    .from('guild_settings')
    .upsert({ guild_id: guildId, data: settings, updated_at: Date.now() }, { onConflict: 'guild_id' });
  if (error) console.error('[db] saveSettings:', error.message);
  return settings;
}

async function updateSettings(guildId, patch) {
  return saveSettings(guildId, mergeDeep(await getSettings(guildId), patch));
}

// ---- Предупреждения ----
async function addWarning(g, u, m, r) {
  const { data, error } = await supabase.from('warnings')
    .insert({ guild_id: g, user_id: u, moderator: m, reason: r || null, created_at: Date.now() })
    .select('id').single();
  if (error) console.error('[db] addWarning:', error.message);
  return data ? data.id : null;
}
async function getWarnings(g, u) {
  const { data, error } = await supabase.from('warnings').select('*')
    .eq('guild_id', g).eq('user_id', u).order('created_at', { ascending: false });
  if (error) console.error('[db] getWarnings:', error.message);
  return data || [];
}
async function clearWarnings(g, u) {
  const { data, error } = await supabase.from('warnings').delete()
    .eq('guild_id', g).eq('user_id', u).select('id');
  if (error) console.error('[db] clearWarnings:', error.message);
  return data ? data.length : 0;
}

// ---- Тикеты ----
async function openTicket(g, c, u) {
  const { data, error } = await supabase.from('tickets')
    .insert({ guild_id: g, channel_id: c, user_id: u, status: 'open', created_at: Date.now() })
    .select('id').single();
  if (error) console.error('[db] openTicket:', error.message);
  return data ? data.id : null;
}
async function closeTicket(c) {
  const { error } = await supabase.from('tickets')
    .update({ status: 'closed', closed_at: Date.now() }).eq('channel_id', c);
  if (error) console.error('[db] closeTicket:', error.message);
}
async function findOpenTicket(g, u) {
  const { data, error } = await supabase.from('tickets').select('*')
    .eq('guild_id', g).eq('user_id', u).eq('status', 'open').maybeSingle();
  if (error) console.error('[db] findOpenTicket:', error.message);
  return data || null;
}

// ---- Reaction roles ----
async function addReactionRole(g, m, e, r, maxRoles = 0) {
  const { data, error } = await supabase.from('reaction_roles')
    .insert({ guild_id: g, message_id: m, emoji: e, role_id: r, max_roles: maxRoles || 0 }).select('id').single();
  if (error) console.error('[db] addReactionRole:', error.message);
  return data ? data.id : null;
}
/** Все привязки одного сообщения (для лимита ролей на панель). */
async function listReactionRolesForMessage(m) {
  const { data, error } = await supabase.from('reaction_roles').select('*').eq('message_id', m);
  if (error) console.error('[db] listReactionRolesForMessage:', error.message);
  return data || [];
}
async function findReactionRole(m, e) {
  const { data, error } = await supabase.from('reaction_roles').select('*')
    .eq('message_id', m).eq('emoji', e).maybeSingle();
  if (error) console.error('[db] findReactionRole:', error.message);
  return data || null;
}
async function listReactionRoles(g) {
  const { data, error } = await supabase.from('reaction_roles').select('*')
    .eq('guild_id', g).order('id', { ascending: true });
  if (error) console.error('[db] listReactionRoles:', error.message);
  return data || [];
}
async function deleteReactionRole(guildId, id) {
  const { error } = await supabase.from('reaction_roles').delete().eq('guild_id', guildId).eq('id', id);
  if (error) console.error('[db] deleteReactionRole:', error.message);
}

// ---- XP ----
async function getXp(g, u) {
  const { data, error } = await supabase.from('xp').select('*')
    .eq('guild_id', g).eq('user_id', u).maybeSingle();
  if (error) console.error('[db] getXp:', error.message);
  return data || { guild_id: g, user_id: u, xp: 0, level: 0 };
}
/**
 * Атомарно получить ежедневную награду. Реализация находится в schema.sql:
 * Postgres блокирует строку XP, проверяет cooldown и в одной транзакции
 * обновляет XP, уровень, историю и время следующего получения.
 */
async function claimDailyReward(g, u, reward, cooldownMs, levelBaseXp, levelExponent, nowMs = Date.now()) {
  const { data, error } = await supabase.rpc('claim_daily_reward', {
    p_guild_id: g,
    p_user_id: u,
    p_reward: Math.trunc(reward),
    p_cooldown_ms: Math.trunc(cooldownMs),
    p_level_base_xp: Number(levelBaseXp),
    p_level_exponent: Number(levelExponent),
    p_now_ms: Math.trunc(nowMs)
  });
  if (error) {
    console.error('[db] claimDailyReward:', error.message);
    throw error;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('claim_daily_reward вернула пустой результат');
  return row;
}
/** Меняет XP на delta (может быть отрицательным). Возвращает новую строку. reason/actor — для истории. */
async function addXpDelta(g, u, delta, reason, actor) {
  const cur = await getXp(g, u);
  const next = Math.max(0, Number(cur.xp || 0) + Number(delta));
  return _writeXp(g, u, next, delta, reason, actor);
}
/** Полностью заменяет XP значением value. */
async function setXpValue(g, u, value, reason, actor) {
  const cur = await getXp(g, u);
  const next = Math.max(0, Number(value));
  return _writeXp(g, u, next, next - Number(cur.xp || 0), reason, actor);
}
async function _writeXp(g, u, next, delta, reason, actor) {
  const level = xpToLevel(next);
  const { data, error } = await supabase.from('xp')
    .upsert({ guild_id: g, user_id: u, xp: next, level, updated_at: Date.now() }, { onConflict: 'guild_id,user_id' })
    .select('*').single();
  if (error) console.error('[db] _writeXp:', error.message);
  if (delta) {
    await supabase.from('xp_history').insert({
      guild_id: g, user_id: u, delta, reason: reason || null, actor: actor || null, created_at: Date.now()
    });
  }
  return data || { guild_id: g, user_id: u, xp: next, level };
}
/** Формула уровня по XP с жёстким потолком MAX_LEVEL. XP после потолка не теряется. */
let _xpFormula = { base: 100, exponent: 2 };
function setXpFormula(base, exponent) { _xpFormula = { base: Number(base) || 100, exponent: Number(exponent) || 2 }; }
function xpToLevel(xp) {
  const { base, exponent } = _xpFormula;
  if (xp < base) return 0;
  return Math.min(MAX_LEVEL, Math.floor(Math.pow(xp / base, 1 / exponent)));
}
function levelToXp(level) {
  const { base, exponent } = _xpFormula;
  return Math.ceil(base * Math.pow(level, exponent));
}
async function topXp(g, limit = 10) {
  const { data, error } = await supabase.from('xp').select('*')
    .eq('guild_id', g).order('xp', { ascending: false }).limit(limit);
  if (error) console.error('[db] topXp:', error.message);
  return (data || []).map((row) => ({ ...row, level: Math.min(MAX_LEVEL, Number(row.level || 0)) }));
}
/** Позиция пользователя в топе по XP (1 = первый). */
async function getXpRank(g, u) {
  const me = await getXp(g, u);
  const { count, error } = await supabase.from('xp')
    .select('*', { count: 'exact', head: true }).eq('guild_id', g).gt('xp', Number(me.xp || 0));
  if (error) console.error('[db] getXpRank:', error.message);
  return {
    rank: (count || 0) + 1,
    xp: Number(me.xp || 0),
    level: Math.min(MAX_LEVEL, Number(me.level || 0)),
    daily_claimed_at: me.daily_claimed_at || null
  };
}

/**
 * Сводка для системы достижений. Читаем только существующие таблицы XP и
 * розыгрышей — отдельная таблица достижений не нужна, поэтому прогресс не
 * теряется при перезапуске и схема базы остаётся совместимой.
 */
async function getAchievementStats(g, u) {
  const countReason = async (reason) => {
    const { count, error } = await supabase.from('xp_history')
      .select('id', { count: 'exact', head: true })
      .eq('guild_id', g).eq('user_id', u).eq('reason', reason);
    if (error) console.error('[db] getAchievementStats:', error.message);
    return Number(count || 0);
  };

  const dailyRows = supabase.from('xp_history')
    .select('created_at').eq('guild_id', g).eq('user_id', u).eq('reason', 'daily')
    .order('created_at', { ascending: false }).limit(90);
  const giveawayRows = supabase.from('giveaways')
    .select('winner_ids').eq('guild_id', g).eq('ended', true).eq('cancelled', false).limit(1000);

  const [dailyCount, messageCount, voiceCount, dailyResult, giveawayResult] = await Promise.all([
    countReason('daily'),
    countReason('message'),
    countReason('voice'),
    dailyRows,
    giveawayRows
  ]);

  if (dailyResult.error) console.error('[db] getAchievementStats daily:', dailyResult.error.message);
  if (giveawayResult.error) console.error('[db] getAchievementStats giveaways:', giveawayResult.error.message);
  const giveawayWins = (giveawayResult.data || []).reduce((total, row) => {
    const winners = Array.isArray(row.winner_ids) ? row.winner_ids : [];
    return total + winners.filter((id) => String(id) === String(u)).length;
  }, 0);

  return {
    dailyCount,
    messageCount,
    voiceMinutes: voiceCount,
    dailyTimestamps: (dailyResult.data || []).map((row) => Number(row.created_at)).filter(Number.isFinite),
    giveawayWins
  };
}

// ---- Whitelist ----
async function whitelistAdd(g, u, by) {
  const { error } = await supabase.from('whitelist')
    .upsert({ guild_id: g, user_id: u, added_by: by || null, created_at: Date.now() }, { onConflict: 'guild_id,user_id' });
  if (error) console.error('[db] whitelistAdd:', error.message);
}
async function whitelistRemove(g, u) {
  const { data, error } = await supabase.from('whitelist').delete()
    .eq('guild_id', g).eq('user_id', u).select('user_id');
  if (error) console.error('[db] whitelistRemove:', error.message);
  return data ? data.length : 0;
}
async function whitelistHas(g, u) {
  const { data, error } = await supabase.from('whitelist').select('user_id')
    .eq('guild_id', g).eq('user_id', u).maybeSingle();
  if (error) console.error('[db] whitelistHas:', error.message);
  return !!data;
}
async function whitelistList(g) {
  const { data, error } = await supabase.from('whitelist').select('*')
    .eq('guild_id', g).order('created_at', { ascending: true });
  if (error) console.error('[db] whitelistList:', error.message);
  return data || [];
}

// ---- История наказаний (mod_actions) ----
async function addModAction(a) {
  const { data, error } = await supabase.from('mod_actions').insert({
    guild_id: a.guild_id, type: a.type, target_id: a.target_id, moderator: a.moderator,
    reason: a.reason || null, duration_ms: a.duration_ms ?? null, expires_at: a.expires_at ?? null,
    active: a.active !== false, created_at: Date.now()
  }).select('*').single();
  if (error) console.error('[db] addModAction:', error.message);
  return data || null;
}
async function getModHistory(g, u, limit = 25) {
  const { data, error } = await supabase.from('mod_actions').select('*')
    .eq('guild_id', g).eq('target_id', u).order('created_at', { ascending: false }).limit(limit);
  if (error) console.error('[db] getModHistory:', error.message);
  return data || [];
}
/** Последнее активное наказание указанного типа (для !checkmute). */
async function getActiveAction(g, u, type) {
  const { data, error } = await supabase.from('mod_actions').select('*')
    .eq('guild_id', g).eq('target_id', u).eq('type', type).eq('active', true)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) console.error('[db] getActiveAction:', error.message);
  return data || null;
}
async function deactivateActions(g, u, type) {
  const { error } = await supabase.from('mod_actions').update({ active: false })
    .eq('guild_id', g).eq('target_id', u).eq('type', type).eq('active', true);
  if (error) console.error('[db] deactivateActions:', error.message);
}
/** Сводка по модератору: сколько каких действий выдал (для !staffstats / истории). */
async function countActionsByModerator(g, moderator) {
  const { data, error } = await supabase.from('mod_actions').select('type')
    .eq('guild_id', g).eq('moderator', moderator);
  if (error) console.error('[db] countActionsByModerator:', error.message);
  const out = {};
  for (const row of data || []) out[row.type] = (out[row.type] || 0) + 1;
  return out;
}

// ---- Полный лог действий (action_logs) ----
async function addActionLog(g, type, actorId, targetId, detail) {
  const { error } = await supabase.from('action_logs').insert({
    guild_id: g, type, actor_id: actorId || null, target_id: targetId || null,
    detail: detail || {}, created_at: Date.now()
  });
  if (error) console.error('[db] addActionLog:', error.message);
}
async function listActionLogs(g, { type, limit = 100 } = {}) {
  let q = supabase.from('action_logs').select('*').eq('guild_id', g);
  if (type) q = q.eq('type', type);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(limit);
  if (error) console.error('[db] listActionLogs:', error.message);
  return data || [];
}

// ---- Backups ----
async function saveBackup(g, data, kind = 'auto', keep = 20) {
  const { data: row, error } = await supabase.from('backups')
    .insert({ guild_id: g, kind, data, created_at: Date.now() }).select('id, created_at').single();
  if (error) { console.error('[db] saveBackup:', error.message); return null; }
  // Чистим старьё: оставляем последние keep копий этого сервера.
  const { data: ids } = await supabase.from('backups').select('id')
    .eq('guild_id', g).order('created_at', { ascending: false });
  if (ids && ids.length > keep) {
    const toDelete = ids.slice(keep).map((r) => r.id);
    await supabase.from('backups').delete().in('id', toDelete);
  }
  return row;
}
async function listBackups(g, limit = 20) {
  const { data, error } = await supabase.from('backups').select('id, kind, created_at')
    .eq('guild_id', g).order('created_at', { ascending: false }).limit(limit);
  if (error) console.error('[db] listBackups:', error.message);
  return data || [];
}
async function getBackup(g, id) {
  const { data, error } = await supabase.from('backups').select('*')
    .eq('guild_id', g).eq('id', id).maybeSingle();
  if (error) console.error('[db] getBackup:', error.message);
  return data || null;
}
async function getLatestBackup(g) {
  const { data, error } = await supabase.from('backups').select('*')
    .eq('guild_id', g).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) console.error('[db] getLatestBackup:', error.message);
  return data || null;
}
async function deleteBackup(g, id) {
  const { data, error } = await supabase.from('backups').delete()
    .eq('guild_id', g).eq('id', id).select('id');
  if (error) console.error('[db] deleteBackup:', error.message);
  return data ? data.length : 0;
}

// ---- Кастомные команды ----
async function addCustomCommand(g, name, response, by) {
  const { error } = await supabase.from('custom_commands')
    .upsert({ guild_id: g, name: name.toLowerCase(), response, created_by: by || null, created_at: Date.now() }, { onConflict: 'guild_id,name' });
  if (error) console.error('[db] addCustomCommand:', error.message);
  return !error;
}
async function removeCustomCommand(g, name) {
  const { data, error } = await supabase.from('custom_commands').delete()
    .eq('guild_id', g).eq('name', name.toLowerCase()).select('name');
  if (error) console.error('[db] removeCustomCommand:', error.message);
  return data ? data.length : 0;
}
async function getCustomCommand(g, name) {
  const { data, error } = await supabase.from('custom_commands').select('*')
    .eq('guild_id', g).eq('name', name.toLowerCase()).maybeSingle();
  if (error) console.error('[db] getCustomCommand:', error.message);
  return data || null;
}
async function listCustomCommands(g) {
  const { data, error } = await supabase.from('custom_commands').select('*')
    .eq('guild_id', g).order('name', { ascending: true });
  if (error) console.error('[db] listCustomCommands:', error.message);
  return data || [];
}

// ---- Sticky Roles ----
async function saveStickyRoles(g, u, roleIds) {
  const { error } = await supabase.from('sticky_roles')
    .upsert({ guild_id: g, user_id: u, role_ids: roleIds, saved_at: Date.now() }, { onConflict: 'guild_id,user_id' });
  if (error) console.error('[db] saveStickyRoles:', error.message);
}
async function getStickyRoles(g, u) {
  const { data, error } = await supabase.from('sticky_roles').select('role_ids')
    .eq('guild_id', g).eq('user_id', u).maybeSingle();
  if (error) console.error('[db] getStickyRoles:', error.message);
  return data && Array.isArray(data.role_ids) ? data.role_ids : [];
}

// ---- Розыгрыши ----
async function createGiveaway(g) {
  const { data, error } = await supabase.from('giveaways').insert({
    guild_id: g.guild_id, channel_id: g.channel_id, message_id: g.message_id || null,
    prize: g.prize, winners: g.winners || 1, ends_at: g.ends_at, requirement: g.requirement || null,
    required_roles: g.required_roles || [], excluded_roles: g.excluded_roles || [],
    host_id: g.host_id || null, created_at: Date.now()
  }).select('*').single();
  if (error) console.error('[db] createGiveaway:', error.message);
  return data || null;
}
async function setGiveawayMessage(id, messageId) {
  const { error } = await supabase.from('giveaways').update({ message_id: messageId }).eq('id', id);
  if (error) console.error('[db] setGiveawayMessage:', error.message);
}
async function getGiveawayByMessage(messageId) {
  const { data, error } = await supabase.from('giveaways').select('*').eq('message_id', messageId).maybeSingle();
  if (error) console.error('[db] getGiveawayByMessage:', error.message);
  return data || null;
}
async function getGiveawayById(g, id) {
  const { data, error } = await supabase.from('giveaways').select('*').eq('guild_id', g).eq('id', id).maybeSingle();
  if (error) console.error('[db] getGiveawayById:', error.message);
  return data || null;
}
async function listGuildGiveaways(g, activeOnly = true) {
  let q = supabase.from('giveaways').select('*').eq('guild_id', g);
  if (activeOnly) q = q.eq('ended', false);
  const { data, error } = await q.order('ends_at', { ascending: true });
  if (error) console.error('[db] listGuildGiveaways:', error.message);
  return data || [];
}
async function listDueGiveaways() {
  const { data, error } = await supabase.from('giveaways').select('*')
    .eq('ended', false).lte('ends_at', Date.now());
  if (error) console.error('[db] listDueGiveaways:', error.message);
  return data || [];
}
/** Розыгрыши, созданные в дашборде, но ещё не опубликованные (нет message_id). */
async function listUnpostedGiveaways() {
  const { data, error } = await supabase.from('giveaways').select('*')
    .eq('ended', false).is('message_id', null);
  if (error) console.error('[db] listUnpostedGiveaways:', error.message);
  return data || [];
}
/** Розыгрыши с запрошенным из дашборда действием (end/cancel/reroll). */
async function listActionGiveaways() {
  const { data, error } = await supabase.from('giveaways').select('*').not('pending_action', 'is', null);
  if (error) console.error('[db] listActionGiveaways:', error.message);
  return data || [];
}
async function setGiveawayAction(g, id, action) {
  const { error } = await supabase.from('giveaways').update({ pending_action: action }).eq('guild_id', g).eq('id', id);
  if (error) console.error('[db] setGiveawayAction:', error.message);
}
async function clearGiveawayAction(id) {
  const { error } = await supabase.from('giveaways').update({ pending_action: null }).eq('id', id);
  if (error) console.error('[db] clearGiveawayAction:', error.message);
}
async function finishGiveaway(id, winnerIds) {
  const { error } = await supabase.from('giveaways').update({ ended: true, winner_ids: winnerIds || [] }).eq('id', id);
  if (error) console.error('[db] finishGiveaway:', error.message);
}
async function setGiveawayWinners(id, winnerIds) {
  const { error } = await supabase.from('giveaways').update({ winner_ids: winnerIds || [] }).eq('id', id);
  if (error) console.error('[db] setGiveawayWinners:', error.message);
}
async function cancelGiveaway(id) {
  const { error } = await supabase.from('giveaways').update({ ended: true, cancelled: true, winner_ids: [] }).eq('id', id);
  if (error) console.error('[db] cancelGiveaway:', error.message);
}
async function addGiveawayEntry(giveawayId, userId) {
  const { data, error } = await supabase.from('giveaway_entries')
    .insert({ giveaway_id: giveawayId, user_id: userId, created_at: Date.now() })
    .select('user_id').maybeSingle();
  if (error) { if (error.code === '23505') return false; console.error('[db] addGiveawayEntry:', error.message); return false; }
  return !!data;
}
async function hasGiveawayEntry(giveawayId, userId) {
  const { data } = await supabase.from('giveaway_entries').select('user_id').eq('giveaway_id', giveawayId).eq('user_id', userId).maybeSingle();
  return !!data;
}
async function getGiveawayEntries(giveawayId) {
  const { data, error } = await supabase.from('giveaway_entries').select('user_id').eq('giveaway_id', giveawayId);
  if (error) console.error('[db] getGiveawayEntries:', error.message);
  return (data || []).map((r) => r.user_id);
}
async function countGiveawayEntries(giveawayId) {
  const { count, error } = await supabase.from('giveaway_entries').select('*', { count: 'exact', head: true }).eq('giveaway_id', giveawayId);
  if (error) console.error('[db] countGiveawayEntries:', error.message);
  return count || 0;
}

module.exports = {
  supabase, defaultSettings, getSettings, saveSettings, updateSettings,
  addCustomCommand, removeCustomCommand, getCustomCommand, listCustomCommands,
  saveStickyRoles, getStickyRoles,
  createGiveaway, setGiveawayMessage, getGiveawayByMessage, getGiveawayById, listGuildGiveaways,
  listDueGiveaways, listUnpostedGiveaways, listActionGiveaways, setGiveawayAction, clearGiveawayAction,
  finishGiveaway, setGiveawayWinners, cancelGiveaway,
  addGiveawayEntry, hasGiveawayEntry, getGiveawayEntries, countGiveawayEntries,
  addWarning, getWarnings, clearWarnings,
  openTicket, closeTicket, findOpenTicket,
  addReactionRole, findReactionRole, listReactionRoles, listReactionRolesForMessage, deleteReactionRole,
  // XP
  getXp, claimDailyReward, addXpDelta, setXpValue, topXp, getXpRank, getAchievementStats, setXpFormula, xpToLevel, levelToXp, MAX_LEVEL,
  // Whitelist
  whitelistAdd, whitelistRemove, whitelistHas, whitelistList,
  // Мод-история
  addModAction, getModHistory, getActiveAction, deactivateActions, countActionsByModerator,
  // Логи
  addActionLog, listActionLogs,
  // Backups
  saveBackup, listBackups, getBackup, getLatestBackup, deleteBackup
};

