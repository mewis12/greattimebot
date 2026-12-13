'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isOwner, createCsrfToken, safeEqual, rateLimit } = require('../dashboard/security');
const { PermissionFlagsBits, PermissionsBitField } = require('discord.js');
const permissions = require('../bot/services/permissions');

test('only the configured Discord ID is the owner', () => {
  assert.equal(isOwner({ id: '1150004638943293522' }, '1150004638943293522'), true);
  assert.equal(isOwner({ id: '8' }, '1150004638943293522'), false);
  assert.equal(isOwner({ id: '1150004638943293522' }, undefined), false);
});

test('CSRF tokens are unpredictable and compared safely', () => {
  const token = createCsrfToken();
  assert.equal(token.length, 64);
  assert.equal(safeEqual(token, token), true);
  assert.equal(safeEqual(token, token + 'x'), false);
  assert.equal(safeEqual(token, undefined), false);
});

test('Dashboard rate limiter blocks the request after the configured window quota', () => {
  const middleware = rateLimit({ windowMs: 60_000, max: 2, key: () => 'test-client' });
  const response = {
    headers: {},
    set(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    send(value) { this.body = value; return this; }
  };
  const request = { ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' } };
  let nextCalls = 0;
  middleware(request, response, () => { nextCalls += 1; });
  middleware(request, response, () => { nextCalls += 1; });
  middleware(request, response, () => { nextCalls += 1; });
  assert.equal(nextCalls, 2);
  assert.equal(response.statusCode, 429);
  assert.ok(Number(response.headers['Retry-After']) >= 1);
});

test('Role management requires both actor and bot hierarchy', () => {
  const guild = { id: '1', ownerId: 'owner' };
  const actor = {
    id: 'moderator', guild,
    permissions: new PermissionsBitField(PermissionFlagsBits.ManageRoles),
    roles: { highest: { position: 5 } }
  };
  const bot = { roles: { highest: { position: 8 } } };
  assert.equal(permissions.canManageRole(actor, { id: 'role', position: 3, managed: false }, bot), true);
  assert.equal(permissions.canManageRole(actor, { id: 'role', position: 5, managed: false }, bot), false);
  assert.equal(permissions.canManageRole(actor, { id: 'role', position: 7, managed: false }, bot), false);
  assert.equal(permissions.canManageMember(actor, { id: 'target', roles: { highest: { position: 6 } } }), false);
});
