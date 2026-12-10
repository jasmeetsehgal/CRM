'use strict';

// Security headers and rate limits, checked through the real Express app.
// These requests never reach the database: the limit and header checks happen before any query.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function withServer(options, fn) {
  const server = await listen(createApp(options));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(base);
  } finally {
    server.close();
  }
}

const post = (base, url, body = {}) => fetch(base + url, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

test('responses carry security headers and do not advertise Express', async () => {
  await withServer({}, async (base) => {
    const res = await fetch(`${base}/staff/`);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
    const csp = res.headers.get('content-security-policy');
    assert.ok(csp, 'no Content-Security-Policy header');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
  });
});

test('sign-in is rate limited per client: the request after the limit gets 429 with a message', async () => {
  await withServer({ rateLimits: { login: 3 } }, async (base) => {
    for (let i = 0; i < 3; i += 1) {
      const res = await post(base, '/api/auth/login', {});
      assert.equal(res.status, 400, `attempt ${i + 1} should reach validation`);
    }
    const blocked = await post(base, '/api/auth/login', {});
    assert.equal(blocked.status, 429);
    const body = await blocked.json();
    assert.match(body.error, /Too many sign-in attempts/);
    assert.ok(blocked.headers.get('ratelimit-policy') || blocked.headers.get('ratelimit'), 'no draft-7 rate limit header');
  });
});

test('the general API limit applies to every /api route, not only sign-in', async () => {
  await withServer({ rateLimits: { api: 2, login: 100 } }, async (base) => {
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await fetch(`${base}/api/properties`)).status);
    assert.deepEqual(statuses.slice(0, 2), [401, 401]);
    assert.equal(statuses[2], 429);
  });
});

test('public pages and the health check are not counted against the API limit', async () => {
  await withServer({ rateLimits: { api: 1, login: 100 } }, async (base) => {
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await fetch(`${base}/staff/`)).status, 200);
    }
  });
});

test('the public enquiry route has its own limit', async () => {
  await withServer({ rateLimits: { public: 2, login: 100, api: 1000 } }, async (base) => {
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await post(base, '/api/public/enquiries', {})).status);
    assert.equal(statuses[0], 400);
    assert.equal(statuses[2], 429);
  });
});
