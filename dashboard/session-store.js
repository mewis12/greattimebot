'use strict';

const session = require('express-session');

/**
 * Ограниченное хранилище сессий для одиночного процесса Dashboard.
 * В отличие от встроенного MemoryStore оно удаляет просроченные записи,
 * ограничивает их число и не оставляет production warning. При нескольких
 * экземплярах панели следует вынести store в Redis/общий backend.
 */
class BoundedSessionStore extends session.Store {
  constructor({ ttlMs = 7 * 24 * 60 * 60 * 1000, maxEntries = 5000 } = {}) {
    super();
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.sessions = new Map();
  }

  prune(now = Date.now()) {
    for (const [sid, value] of this.sessions) {
      if (value.expiresAt <= now) this.sessions.delete(sid);
    }
    while (this.sessions.size > this.maxEntries) {
      const first = this.sessions.keys().next().value;
      if (first === undefined) break;
      this.sessions.delete(first);
    }
  }

  get(sid, callback) {
    const value = this.sessions.get(sid);
    if (!value || value.expiresAt <= Date.now()) {
      this.sessions.delete(sid);
      return callback(null, null);
    }
    return callback(null, value.session);
  }

  set(sid, sess, callback = () => {}) {
    const cookieMaxAge = Number(sess?.cookie?.maxAge) || this.ttlMs;
    this.sessions.set(sid, { session: sess, expiresAt: Date.now() + Math.min(cookieMaxAge, this.ttlMs) });
    this.prune();
    callback(null);
  }

  touch(sid, sess, callback = () => {}) {
    const value = this.sessions.get(sid);
    if (value) {
      const cookieMaxAge = Number(sess?.cookie?.maxAge) || this.ttlMs;
      value.expiresAt = Date.now() + Math.min(cookieMaxAge, this.ttlMs);
    }
    callback(null);
  }

  destroy(sid, callback = () => {}) {
    this.sessions.delete(sid);
    callback(null);
  }

  clear(callback = () => {}) {
    this.sessions.clear();
    callback(null);
  }
}

module.exports = BoundedSessionStore;
