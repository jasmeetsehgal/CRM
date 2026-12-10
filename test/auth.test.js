'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword, newSessionToken } = require('../src/services/password');
const { validateLogin, validateUserUpdate } = require('../src/services/validate');

test('password hash verifies the right password and rejects others', () => {
  const stored = hashPassword('correct horse');
  assert.match(stored, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(verifyPassword('correct horse', stored), true);
  assert.equal(verifyPassword('wrong horse', stored), false);
});

test('each hash uses a fresh salt', () => {
  assert.notEqual(hashPassword('same'), hashPassword('same'));
});

test('malformed or missing stored hashes never verify', () => {
  assert.equal(verifyPassword('x', undefined), false);
  assert.equal(verifyPassword('x', 'plaintext'), false);
  assert.equal(verifyPassword('x', 'md5$aa$bb'), false);
});

test('session tokens are 64 hex characters and differ each time', () => {
  const a = newSessionToken();
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, newSessionToken());
});

test('login validation needs a valid email and a password', () => {
  assert.deepEqual(validateLogin({ email: 'a@example.com', password: 'secret' }), {});
  const errors = validateLogin({ email: 'nope', password: '' });
  assert.ok(errors.email && errors.password);
});

test('user update accepts a known role or a password of 8+ characters', () => {
  assert.deepEqual(validateUserUpdate({ role: 'viewer' }), {});
  assert.deepEqual(validateUserUpdate({ password: 'longenough' }), {});
  assert.ok(validateUserUpdate({ role: 'god' }).role);
  assert.ok(validateUserUpdate({ password: 'short' }).password);
  assert.ok(validateUserUpdate({}).body);
});
