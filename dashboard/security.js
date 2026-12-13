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

/**
 * Небольшой встроенный rate-limit для внешнего дашборда.
 * Он намеренно не зависит от session store и ограничивает злоупотребление
 * OAuth/POST даже до того, как запрос попадёт в обработчики.
 */
function rateLimit({ windowMs = 60_000, max = 120, key = (req) => req.ip || req.socket.remoteAddress || 'unknown' } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const bucketKey = String(key(req));
    let bucket = buckets.get(bucketKey);
    if (!bucket || now - bucket.startedAt >= windowMs) {
      bucket = { startedAt: now, count: 0 };
      buckets.set(bucketKey, bucket);
    }
    bucket.count += 1;
    if (buckets.size > 10_000) {
      for (const [k, value] of buckets) {
        if (now - value.startedAt >= windowMs) buckets.delete(k);
      }
    }
    res.set('X-RateLimit-Limit', String(max));
    res.set('X-RateLimit-Remaining', String(Math.max(0, max - bucket.count)));
    if (bucket.count > max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.startedAt + windowMs - now) / 1000));
      res.set('Retry-After', String(retryAfter));
      return res.status(429).send('Слишком много запросов. Попробуйте позже.');
    }
    next();
  };
}

module.exports = { isOwner, createCsrfToken, safeEqual, rateLimit };
