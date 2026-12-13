'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isOwner, createCsrfToken, safeEqual } = require('../dashboard/security');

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

