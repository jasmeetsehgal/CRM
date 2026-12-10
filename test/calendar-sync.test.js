'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGoogleAdapter } = require('../src/services/calendar-sync/google');
const { createOutlookAdapter } = require('../src/services/calendar-sync/outlook');
const { pushEvents, adapters } = require('../src/services/calendar-sync');
const http = require('node:http');

const googleCfg = { enabled: true, clientId: 'gid', clientSecret: 'gsecret', redirectUri: 'https://crm.test/cb/google', calendarId: 'primary', timeoutMs: 2000 };
const outlookCfg = { enabled: true, clientId: 'mid', clientSecret: 'msecret', redirectUri: 'https://crm.test/cb/outlook', tenantId: 'common', timeoutMs: 2000 };
const event = {
  _id: 'e1', uid: 'e1@crm.local', title: 'Open home', location: '12 Crown St', notes: 'bring keys',
  startsAt: new Date('2026-12-11T01:00:00Z'), endsAt: new Date('2026-12-11T02:00:00Z'), status: 'scheduled',
};

/** Returns a fetch stub that records calls and replies from a queue. */
function stubFetch(replies) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url, opts });
    const r = replies.shift() || { status: 200, body: {} };
    const status = r.status || 200;
    const text = status === 204 ? null : (r.raw ?? JSON.stringify(r.body ?? {}));
    return new Response(text, { status, headers: r.headers });
  };
  return { fetchImpl, calls };
}

test('calendar sync is off unless the flag and credentials are all set', () => {
  assert.equal(createGoogleAdapter({ ...googleCfg, enabled: false }).isEnabled(), false);
  assert.equal(createGoogleAdapter({ ...googleCfg, clientSecret: '' }).isEnabled(), false);
  assert.equal(createOutlookAdapter({ ...outlookCfg, redirectUri: '' }).isEnabled(), false);
  assert.equal(createOutlookAdapter(outlookCfg).isEnabled(), true);
  const all = adapters({ google: { enabled: false }, outlook: { enabled: false } });
  assert.deepEqual(Object.keys(all).sort(), ['google', 'outlook']);
});

test('Google consent URL asks for offline access and carries the state', () => {
  const url = new URL(createGoogleAdapter(googleCfg).authorizeUrl('st-1'));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('client_id'), 'gid');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('state'), 'st-1');
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/calendar.events');
});

test('Outlook consent URL uses the tenant and asks for offline_access', () => {
  const url = new URL(createOutlookAdapter({ ...outlookCfg, tenantId: 'contoso' }).authorizeUrl('st-2'));
  assert.equal(url.pathname, '/contoso/oauth2/v2.0/authorize');
  assert.match(url.searchParams.get('scope'), /offline_access/);
  assert.equal(url.searchParams.get('state'), 'st-2');
});

test('Google code exchange posts the form and returns tokens', async () => {
  const { fetchImpl, calls } = stubFetch([{ body: { access_token: 'at', refresh_token: 'rt', expires_in: 3600 } }]);
  const out = await createGoogleAdapter(googleCfg).exchangeCode('code-9', { fetchImpl });
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token');
  const form = new URLSearchParams(calls[0].opts.body);
  assert.equal(form.get('grant_type'), 'authorization_code');
  assert.equal(form.get('code'), 'code-9');
  assert.equal(form.get('client_secret'), 'gsecret');
  assert.equal(out.accessToken, 'at');
  assert.equal(out.refreshToken, 'rt');
  assert.ok(out.expiresAt > new Date());
});

test('Google refresh with no new refresh token returns null for it', async () => {
  const { fetchImpl } = stubFetch([{ body: { access_token: 'at2' } }]);
  const out = await createGoogleAdapter(googleCfg).refresh('rt', { fetchImpl });
  assert.equal(out.accessToken, 'at2');
  assert.equal(out.refreshToken, null);
});

test('Google upsert creates with POST, then PATCHes the same event id', async () => {
  const { fetchImpl, calls } = stubFetch([{ body: { id: 'g-123' } }, { body: { id: 'g-123' } }]);
  const adapter = createGoogleAdapter(googleCfg);
  const id = await adapter.upsert(event, { accessToken: 'at', fetchImpl });
  assert.equal(id, 'g-123');
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(calls[0].url, 'https://www.googleapis.com/calendar/v3/calendars/primary/events');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer at');
  const body = JSON.parse(calls[0].opts.body);
  assert.equal(body.summary, 'Open home');
  assert.equal(body.start.dateTime, '2026-12-11T01:00:00.000Z');
  assert.equal(body.extendedProperties.private.crmUid, 'e1@crm.local');

  await adapter.upsert(event, { accessToken: 'at', remoteId: 'g-123', fetchImpl });
  assert.equal(calls[1].opts.method, 'PATCH');
  assert.equal(calls[1].url, 'https://www.googleapis.com/calendar/v3/calendars/primary/events/g-123');
});

test('Google remove treats 404 and 410 as already gone, but other errors throw', async () => {
  const adapter = createGoogleAdapter(googleCfg);
  await adapter.remove('g-1', { accessToken: 'at', fetchImpl: stubFetch([{ status: 404, raw: 'nope' }]).fetchImpl });
  await adapter.remove('g-1', { accessToken: 'at', fetchImpl: stubFetch([{ status: 410, raw: 'gone' }]).fetchImpl });
  await assert.rejects(adapter.remove('g-1', { accessToken: 'at', fetchImpl: stubFetch([{ status: 500, raw: 'boom' }]).fetchImpl }),
    (err) => err.status === 500 && /500/.test(err.message));
});

test('a 401 from Google is reported with status 401 so the caller can refresh', async () => {
  const adapter = createGoogleAdapter(googleCfg);
  await assert.rejects(adapter.upsert(event, { accessToken: 'old', fetchImpl: stubFetch([{ status: 401, raw: 'expired' }]).fetchImpl }),
    (err) => err.status === 401);
});

test('Outlook upsert posts to Graph and PATCHes by id; remove deletes', async () => {
  const { fetchImpl, calls } = stubFetch([{ body: { id: 'o-7' } }, { body: { id: 'o-7' } }, { status: 204, raw: '' }]);
  const adapter = createOutlookAdapter(outlookCfg);
  assert.equal(await adapter.upsert(event, { accessToken: 'at', fetchImpl }), 'o-7');
  assert.equal(calls[0].url, 'https://graph.microsoft.com/v1.0/me/events');
  const body = JSON.parse(calls[0].opts.body);
  assert.equal(body.subject, 'Open home');
  assert.equal(body.start.timeZone, 'UTC');
  assert.equal(body.start.dateTime, '2026-12-11T01:00:00');
  assert.equal(body.location.displayName, '12 Crown St');
  await adapter.upsert(event, { accessToken: 'at', remoteId: 'o-7', fetchImpl });
  assert.equal(calls[1].opts.method, 'PATCH');
  assert.equal(calls[1].url, 'https://graph.microsoft.com/v1.0/me/events/o-7');
  await adapter.remove('o-7', { accessToken: 'at', fetchImpl });
  assert.equal(calls[2].opts.method, 'DELETE');
});

test('Outlook code exchange uses the tenant token endpoint', async () => {
  const { fetchImpl, calls } = stubFetch([{ body: { access_token: 'mat', refresh_token: 'mrt', expires_in: 3600 } }]);
  const out = await createOutlookAdapter({ ...outlookCfg, tenantId: 'contoso' }).exchangeCode('c', { fetchImpl });
  assert.equal(calls[0].url, 'https://login.microsoftonline.com/contoso/oauth2/v2.0/token');
  assert.equal(out.refreshToken, 'mrt');
});

test('pushEvents creates, updates, removes and records remote ids, collecting failures per event', async () => {
  const seen = [];
  const fake = {
    provider: 'google',
    upsert: async (e, { remoteId }) => {
      seen.push(['upsert', e._id, remoteId || null]);
      if (e._id === 'bad') throw new Error('rejected');
      return remoteId || `new-${e._id}`;
    },
    remove: async (remoteId) => { seen.push(['remove', remoteId]); },
  };
  const events = [
    { ...event, _id: 'a', status: 'scheduled' },
    { ...event, _id: 'b', status: 'scheduled', remoteIds: { google: 'g-b' } },
    { ...event, _id: 'c', status: 'cancelled', remoteIds: { google: 'g-c' } },
    { ...event, _id: 'd', status: 'cancelled' },
    { ...event, _id: 'bad', status: 'scheduled' },
    { ...event, _id: 'done', status: 'done' },
  ];
  const out = await pushEvents({ adapter: fake, accessToken: 'at', events });
  assert.deepEqual(seen, [['upsert', 'a', null], ['upsert', 'b', 'g-b'], ['remove', 'g-c'], ['upsert', 'bad', null]]);
  assert.equal(out.created, 1);
  assert.equal(out.updated, 1);
  assert.equal(out.removed, 1);
  assert.equal(out.failed, 1);
  assert.deepEqual(out.errors, [{ eventId: 'bad', message: 'rejected' }]);
  assert.deepEqual(out.remoteIds.map((r) => [r.eventId, r.remoteId]), [['a', 'new-a'], ['b', 'g-b'], ['c', null]]);
});

test('Google adapter works end to end against a local mock of the Calendar API', async () => {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      received.push({ method: req.method, path: req.url, auth: req.headers.authorization, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'mock-evt-1' }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  // Send the adapter's calls to the mock by rewriting the host, which keeps the adapter's own paths and bodies.
  const fetchImpl = (url, opts) => fetch(url.replace('https://www.googleapis.com', base), opts);
  try {
    const id = await createGoogleAdapter(googleCfg).upsert(event, { accessToken: 'tok', fetchImpl });
    assert.equal(id, 'mock-evt-1');
    assert.equal(received[0].path, '/calendar/v3/calendars/primary/events');
    assert.equal(received[0].auth, 'Bearer tok');
    assert.match(received[0].body, /"summary":"Open home"/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
