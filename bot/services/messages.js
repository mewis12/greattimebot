'use strict';

const { EmbedBuilder } = require('discord.js');

/** Midnight-палитра для коротких ответов команд. */
const COLORS = Object.freeze({
  info: 0x9b7cff,
  success: 0x57f287,
  warning: 0xf59e0b,
  error: 0xed4245
});

const HEADERS = Object.freeze({
  info: '✦ GreatTime',
  success: '✅ Готово',
  warning: '⏳ Внимание',
  error: '⚠️ Не получилось'
});

function inferKind(text) {
  const value = String(text || '').trim();
  if (/^(✅|🎉|➕|➖|♻️|🔓|🔒|🟢)/u.test(value)) return 'success';
  if (/^(⚠️|⛔|❌|🚫)/u.test(value)) return 'error';
  if (/^(⏳|⌛)/u.test(value)) return 'warning';
  return 'info';
}

/** Создаёт компактный брендированный Embed для короткого ответа. */
function textEmbed(text, kind = inferKind(text), title) {
  const safeKind = COLORS[kind] ? kind : 'info';
  return new EmbedBuilder()
    .setColor(COLORS[safeKind])
    .setTitle(title || HEADERS[safeKind])
    .setDescription(String(text || '—').slice(0, 4096))
    .setFooter({ text: 'GreatTime • Midnight' })
    .setTimestamp();
}

function decorateEmbeds(embeds) {
  for (const embed of embeds || []) {
    if (!embed || typeof embed.setFooter !== 'function' || !embed.data) continue;
    if (!embed.data.footer) embed.setFooter({ text: 'GreatTime • Midnight' });
    if (!embed.data.timestamp) embed.setTimestamp();
  }
  return embeds;
}

/**
 * Превращает короткий content-ответ в единый Midnight Embed.
 * Сложные ответы с собственными embeds/components не затрагиваются.
 */
function stylePayload(payload, options = {}) {
  if (typeof payload === 'string') {
    return { embeds: [textEmbed(payload, options.kind, options.title)] };
  }
  if (!payload || typeof payload !== 'object') return payload;
  if (payload.embeds?.length) {
    decorateEmbeds(payload.embeds);
    return payload;
  }
  if (typeof payload.content !== 'string') return payload;
  const { content, ...rest } = payload;
  return { ...rest, embeds: [textEmbed(content, options.kind, options.title)] };
}

module.exports = { COLORS, HEADERS, inferKind, textEmbed, decorateEmbeds, stylePayload };

