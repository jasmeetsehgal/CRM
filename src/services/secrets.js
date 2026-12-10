'use strict';

/**
 * Encryption for provider OAuth tokens, and signing for OAuth `state` values.
 * Key comes from CALENDAR_TOKEN_KEY. Nothing here works without it, so tokens are never stored in clear text.
 */

const crypto = require('crypto');

function deriveKey(secret) {
  return crypto.createHash('sha256').update(String(secret)).digest();
}

/** AES-256-GCM. Output is `iv.tag.ciphertext`, base64url parts. */
function encryptSecret(plain, secret) {
  if (!secret) throw new Error('CALENDAR_TOKEN_KEY is not configured');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, data].map((b) => b.toString('base64url')).join('.');
}

function decryptSecret(payload, secret) {
  if (!secret) throw new Error('CALENDAR_TOKEN_KEY is not configured');
  const [ivB, tagB, dataB] = String(payload).split('.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret), Buffer.from(ivB, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataB, 'base64url')), decipher.final()]).toString('utf8');
}

/** Signs a small JSON payload with an expiry, for OAuth `state`. Returns `body.signature`. */
function signState(payload, secret, ttlMs = 10 * 60 * 1000) {
  if (!secret) throw new Error('CALENDAR_TOKEN_KEY is not configured');
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlMs })).toString('base64url');
  const sig = crypto.createHmac('sha256', deriveKey(`state:${secret}`)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

/** Returns the payload when the signature is valid and not expired, otherwise null. */
function verifyState(state, secret) {
  if (!secret || typeof state !== 'string') return null;
  const [body, sig] = state.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', deriveKey(`state:${secret}`)).update(body).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  if (!payload.exp || payload.exp < Date.now()) return null;
  return payload;
}

module.exports = { encryptSecret, decryptSecret, signState, verifyState };
