'use strict';

/**
 * Веб-дашборд GreatTime Bot. Логин через Discord OAuth2, выбор сервера,
 * страницы настроек модулей. Всё сохраняется в общую БД (shared/db.js),
 * откуда бот читает настройки без перезапуска.
 */

const path = require('path');
const express = require('express');
const session = require('express-session');
const BoundedSessionStore = require('./session-store');
require('dotenv').config();

const db = require('../shared/db');
const settingsRoutes = require('./routes/settings');
const { buildCatalog, stats } = require('./catalog');
const { isOwner, createCsrfToken, safeEqual, rateLimit } = require('./security');
const { PermissionFlagsBits } = require('discord.js');

// Каталог команд строим один раз при старте (список статичен в рамках процесса).
const COMMAND_CATALOG = buildCatalog();
const COMMAND_STATS = stats(COMMAND_CATALOG);

const app = express();
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
Object.assign(app.locals, require('./midnight'));
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;
const { CLIENT_ID, CLIENT_SECRET, OAUTH_REDIRECT_URI, SESSION_SECRET, DISCORD_TOKEN, OWNER_DISCORD_ID } = process.env;
const IS_TEST = process.env.NODE_ENV === 'test';
if (!OWNER_DISCORD_ID || !/^\d{17,20}$/.test(OWNER_DISCORD_ID)) throw new Error('OWNER_DISCORD_ID must be set to the owner Discord user ID');
if (!SESSION_SECRET && !IS_TEST) throw new Error('SESSION_SECRET must be set outside tests');
if (SESSION_SECRET && SESSION_SECRET.length < 32 && !IS_TEST) throw new Error('SESSION_SECRET must contain at least 32 characters');
if (!DISCORD_TOKEN && !IS_TEST) throw new Error('DISCORD_TOKEN must be set for dashboard Discord API access');
if (!IS_TEST && (!CLIENT_ID || !CLIENT_SECRET || !OAUTH_REDIRECT_URI)) throw new Error('CLIENT_ID, CLIENT_SECRET and OAUTH_REDIRECT_URI must be set');
if (!IS_TEST && process.env.NODE_ENV === 'production' && !String(OAUTH_REDIRECT_URI).startsWith('https://')) {
  throw new Error('OAUTH_REDIRECT_URI must use HTTPS in production');
}

const DISCORD_API = 'https://discord.com/api/v10';
const SCOPES = ['identify', 'guilds'];
// ADMINISTRATOR (0x8). BigInt — permissions приходит огромным числом.
const ADMINISTRATOR = 0x8n;

// Кэш серверов, где присутствует сам бот (по токену бота).
let _botGuilds = { ids: new Set(), at: 0 };
async function getBotGuildIds() {
  if (!DISCORD_TOKEN) return new Set();
  if (Date.now() - _botGuilds.at < 30000) return _botGuilds.ids;
  try {
    const res = await fetch(`${DISCORD_API}/users/@me/guilds`, { headers: { Authorization: `Bot ${DISCORD_TOKEN}` } });
    const data = await res.json();
    _botGuilds = { ids: new Set(Array.isArray(data) ? data.map((g) => g.id) : []), at: Date.now() };
  } catch (err) {
    console.error('[dashboard] getBotGuildIds:', err.message);
  }
  return _botGuilds.ids;
}

// Кэш профиля бота (имя/аватар/id) — для страницы «о боте».
let _botUser = { data: null, at: 0 };
async function getBotUser() {
  if (!DISCORD_TOKEN) return null;
  if (_botUser.data && Date.now() - _botUser.at < 300000) return _botUser.data;
  try {
    const res = await fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bot ${DISCORD_TOKEN}` } });
    if (res.ok) _botUser = { data: await res.json(), at: Date.now() };
  } catch (err) {
    console.error('[dashboard] getBotUser:', err.message);
  }
  return _botUser.data;
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(rateLimit({ windowMs: 60_000, max: 300 }));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; img-src 'self' https://cdn.discordapp.com data:; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'"
  });
  next();
});
app.use(express.urlencoded({ extended: true, limit: '50kb' }));
app.use(express.json({ limit: '50kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: SESSION_SECRET,
  store: new BoundedSessionStore(),
  resave: false,
  saveUninitialized: false,
  name: 'greattime.sid',
  cookie: { maxAge: 7 * 24 * 3600 * 1000, httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' }
}));

function requireOwner(req, res, next) {
  if (!req.session.user) return res.redirect('/login');
  if (!isOwner(req.session.user, OWNER_DISCORD_ID)) return res.status(403).send('Доступ разрешён только владельцу панели.');
  if (!req.session.csrfToken) req.session.csrfToken = createCsrfToken();
  // res.locals заполняется раньше маршрута; обновляем значение и для
  // уже существующих сессий, созданных до появления CSRF-защиты.
  res.locals.csrfToken = req.session.csrfToken;
  next();
}
function verifyCsrf(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const submitted = req.get('x-csrf-token') || req.body?._csrf;
  if (!safeEqual(submitted, req.session.csrfToken)) return res.status(403).send('Недействительный CSRF-токен.');
  next();
}

const INVITE_PERMISSIONS = [
  'ViewChannel', 'SendMessages', 'SendMessagesInThreads', 'EmbedLinks', 'ReadMessageHistory',
  'AddReactions', 'UseExternalEmojis', 'ManageMessages', 'ManageChannels', 'ManageRoles',
  'ManageNicknames', 'BanMembers', 'KickMembers', 'ModerateMembers', 'ManageWebhooks',
  'ViewAuditLog', 'ManageGuild'
].reduce((bits, name) => bits | BigInt(PermissionFlagsBits[name]), 0n).toString();
const INVITE_URL = CLIENT_ID
  ? `https://discord.com/oauth2/authorize?client_id=${CLIENT_ID}&permissions=${INVITE_PERMISSIONS}&scope=bot%20applications.commands`
  : null;

app.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  res.locals.user = req.session.user || null;
  const list = req.session.guilds || [];
  res.locals.current = list.find(g => g.id === req.query.server) || null;
  res.locals.inviteUrl = INVITE_URL;
  res.locals.csrfToken = req.session.csrfToken || null;
  next();
});

app.get('/', (req, res) => res.redirect(isOwner(req.session.user, OWNER_DISCORD_ID) ? '/dashboard' : '/login'));
app.get('/commands', requireOwner, (req, res) => {
  res.render('commands', { catalog: COMMAND_CATALOG, stats: COMMAND_STATS });
});

app.get('/bot', requireOwner, asyncRoute(async (req, res) => {
  const [botUser, botGuilds] = await Promise.all([getBotUser(), getBotGuildIds()]);
  const avatar = botUser && botUser.avatar
    ? `https://cdn.discordapp.com/avatars/${botUser.id}/${botUser.avatar}.png?size=128`
    : null;
  res.render('botinfo', {
    bot: botUser ? { id: botUser.id, name: botUser.global_name || botUser.username, avatar } : null,
    serverCount: botGuilds.size,
    stats: COMMAND_STATS
  });
}));

app.get('/login', (req, res) => {
  if (isOwner(req.session.user, OWNER_DISCORD_ID)) return res.redirect('/dashboard');
  res.render('index');
});

app.get('/auth/discord', rateLimit({ windowMs: 10 * 60_000, max: 20 }), (req, res) => {
  if (!CLIENT_ID || !CLIENT_SECRET) return res.status(500).send('Не заданы CLIENT_ID / CLIENT_SECRET в .env');
  const state = createCsrfToken();
  req.session.oauthState = state;
  const url =
    `https://discord.com/oauth2/authorize?client_id=${CLIENT_ID}` +
    `&redirect_uri=${encodeURIComponent(OAUTH_REDIRECT_URI)}` +
    `&state=${encodeURIComponent(state)}` +
    `&response_type=code&scope=${encodeURIComponent(SCOPES.join(' '))}`;
  res.redirect(url);
});

app.get('/auth/callback', asyncRoute(async (req, res) => {
  const code = req.query.code;
  const state = req.query.state;
  if (!code || !safeEqual(state, req.session.oauthState)) return res.status(400).send('Недействительный OAuth state.');
  delete req.session.oauthState;
  try {
    const tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: CLIENT_ID, client_secret: CLIENT_SECRET,
        grant_type: 'authorization_code', code, redirect_uri: OAUTH_REDIRECT_URI
      })
    });
    const token = await tokenRes.json();
    if (!tokenRes.ok || !token.access_token) throw new Error('Discord OAuth token exchange failed');

    const auth = { headers: { Authorization: `Bearer ${token.access_token}` } };
    const [me, guilds] = await Promise.all([
      fetch(`${DISCORD_API}/users/@me`, auth).then((r) => r.json()),
      fetch(`${DISCORD_API}/users/@me/guilds`, auth).then((r) => r.json())
    ]);

    const user = { id: me.id, username: me.username, global_name: me.global_name, avatar: me.avatar };
    if (!isOwner(user, OWNER_DISCORD_ID)) return res.status(403).send('Доступ разрешён только владельцу панели.');
    const ownerGuilds = (Array.isArray(guilds) ? guilds : []).filter((g) => {
      if (g.owner) return true;
      try { return (BigInt(g.permissions) & ADMINISTRATOR) === ADMINISTRATOR; } catch { return false; }
    });
    req.session.regenerate((regenerateError) => {
      if (regenerateError) return res.status(500).send('Ошибка создания защищённой сессии.');
      req.session.user = user;
      req.session.guilds = ownerGuilds;
      req.session.csrfToken = createCsrfToken();
      res.redirect('/dashboard');
    });
  } catch (err) {
    console.error('[dashboard] OAuth ошибка:', err);
    res.status(500).send('Ошибка авторизации. Проверь redirect URI и секреты в .env.');
  }
}));

app.post('/logout', requireOwner, verifyCsrf, (req, res) => { req.session.destroy(() => res.redirect('/login')); });

app.get('/dashboard', requireOwner, asyncRoute(async (req, res) => {
  const botGuilds = await getBotGuildIds();
  const guilds = (req.session.guilds || []).map((g) => ({ ...g, botPresent: botGuilds.has(g.id) }));
  const first = guilds.find(g => g.botPresent);
  if (first && req.query.choose !== '1') return res.redirect('/dashboard/' + first.id + '/overview');
  res.render('dashboard', { guilds });
}));

app.use('/dashboard/:guildId', requireOwner, asyncRoute(async (req, res, next) => {
  const guild = (req.session.guilds || []).find((g) => g.id === req.params.guildId);
  if (!guild) return res.status(403).send('Нет доступа к этому серверу.');
  req.guild = guild;
  res.locals.current = guild;
  try {
    req.settings = await db.getSettings(guild.id);
    const botGuilds = await getBotGuildIds();
    req.botPresent = botGuilds.has(guild.id);
    next();
  } catch (err) {
    console.error('[dashboard] getSettings:', err);
    res.status(500).send('Ошибка чтения настроек из Supabase.');
  }
}), verifyCsrf, settingsRoutes);

app.use((err, req, res, next) => {
  console.error('[dashboard] request error:', err);
  if (res.headersSent) return next(err);
  res.status(500).send('Внутренняя ошибка панели.');
});

if (require.main === module) app.listen(PORT, '127.0.0.1', () => console.log(`[dashboard] Запущен: http://127.0.0.1:${PORT}`));

module.exports = { app, isOwner, createCsrfToken, safeEqual };
