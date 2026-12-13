'use strict';

const crypto = require('crypto');

function isOwner(user, ownerId) {
  return Boolean(user && typeof ownerId === 'string' && user.id === ownerId);
}

function createCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { isOwner, createCsrfToken, safeEqual };

