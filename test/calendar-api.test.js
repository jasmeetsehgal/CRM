'use strict';

// Calendar API integration tests. Need MongoDB: set TEST_MONGODB_URI. Skipped otherwise.
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const URI = process.env.TEST_MONGODB_URI;
const ADMIN = 'test-admin-token';
process.env.ADMIN_TOKEN = ADMIN;
const skip = !URI && 'TEST_MONGODB_URI not set';

test('calendar API integration', { skip }, async (t) => {
  const config = require('../src/config');
  config.adminToken = ADMIN;
  config.calendar.tokenKey = 'calendar-test-key-0123456789';
  const { createApp } = require('../src/app');
  const models = require('../src/models');
  const { Agent, Property, Lead, CalendarEvent, CalendarConnection, AuditLog, Session } = models;

  await mongoose.connect(URI, { dbName: 'crm_test' });
  await Promise.all([Agent.deleteMany({}), Property.deleteMany({}), Lead.deleteMany({}), CalendarEvent.deleteMany({}),
    CalendarConnection.deleteMany({}), AuditLog.deleteMany({}), Session.deleteMany({})]);
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;

  const call = async (method, path, { body, key, admin, raw, type } = {}) => {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (type) headers['Content-Type'] = type;
    if (key) headers.Authorization = `Bearer ${key}`;
    if (admin) headers['X-Admin-Token'] = ADMIN;
    const res = await fetch(base + path, { method, headers, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const text = await res.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch (_) { /* not JSON */ }
    return { status: res.status, body: parsed, headers: res.headers };
  };

  const jo = (await call('POST', '/api/agents', { admin: true, body: { name: 'jo', email: 'jo@example.com' } })).body;
  const sam = (await call('POST', '/api/agents', { admin: true, body: { name: 'sam', email: 'sam@example.com' } })).body;
  const future = (h) => new Date(Date.now() + h * 3600e3).toISOString();
  let eventId;

  await t.test('creating an appointment needs an API key and valid times', async () => {
    assert.equal((await call('POST', '/api/calendar/events', { body: {} })).status, 401);
    const bad = await call('POST', '/api/calendar/events', { key: jo.apiKey, body: { kind: 'appointment', title: 'x', startsAt: future(2), endsAt: future(1) } });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.details.endsAt);
  });

  await t.test('an appointment and a follow-up are created and listed by date range', async () => {
    const appt = await call('POST', '/api/calendar/events', { key: jo.apiKey, body: { kind: 'appointment', title: 'Open home', startsAt: future(2), endsAt: future(3), location: '12 Crown St' } });
    assert.equal(appt.status, 201);
    eventId = appt.body._id;
    assert.match(appt.body.uid, /@crm\.local$/);
    const fu = await call('POST', '/api/calendar/events', { key: jo.apiKey, body: { kind: 'follow_up', title: 'Call Priya', dueAt: future(-1) } });
    assert.equal(fu.status, 201);
    assert.equal(new Date(fu.body.endsAt) - new Date(fu.body.startsAt), 30 * 60e3);
    const list = await call('GET', `/api/calendar/events?from=${encodeURIComponent(future(-5))}&to=${encodeURIComponent(future(10))}`, { key: jo.apiKey });
    assert.equal(list.body.total, 2);
    const other = await call('GET', '/api/calendar/events', { key: sam.apiKey });
    assert.equal(other.body.total, 0, 'events are private to their owner');
  });

  await t.test('alerts show the appointment as upcoming and the follow-up as overdue', async () => {
    const res = await call('GET', '/api/calendar/alerts?hours=48', { key: jo.apiKey });
    assert.equal(res.body.upcomingAppointments.length, 1);
    assert.equal(res.body.overdueFollowUps.length, 1);
    assert.equal(res.body.overdueFollowUps[0].title, 'Call Priya');
  });

  await t.test('only the owner can edit or cancel, and a cancelled event leaves the alerts', async () => {
    assert.equal((await call('PATCH', `/api/calendar/events/${eventId}`, { key: sam.apiKey, body: { title: 'x' } })).status, 403);
    const edited = await call('PATCH', `/api/calendar/events/${eventId}`, { key: jo.apiKey, body: { title: 'Open home (moved)' } });
    assert.equal(edited.body.title, 'Open home (moved)');
    const cancelled = await call('POST', `/api/calendar/events/${eventId}/cancel`, { key: jo.apiKey });
    assert.equal(cancelled.body.status, 'cancelled');
    const alerts = await call('GET', '/api/calendar/alerts', { key: jo.apiKey });
    assert.equal(alerts.body.upcomingAppointments.length, 0);
  });

  await t.test('a lead from another agent cannot be linked', async () => {
    const property = await Property.create({
      address: '1 Test St', suburb: 'Glebe', postcode: '2037', listingType: 'sale', propertyType: 'house', price: 1000000, listingAgent: sam._id,
    });
    const lead = await Lead.create({ name: 'Ann', email: 'ann@example.com', message: 'hi', property: property._id, assignedAgent: sam._id });
    const denied = await call('POST', '/api/calendar/events', { key: jo.apiKey, body: { kind: 'follow_up', title: 'x', dueAt: future(1), leadId: String(lead._id) } });
    assert.equal(denied.status, 403);
    const allowed = await call('POST', '/api/calendar/events', { key: sam.apiKey, body: { kind: 'follow_up', title: 'x', dueAt: future(1), leadId: String(lead._id) } });
    assert.equal(allowed.status, 201);
  });

  let feedUrl;
  await t.test('the ICS feed works with the personal token, and rejects a wrong one', async () => {
    const tok = await call('POST', '/api/calendar/feed-token', { key: jo.apiKey });
    assert.equal(tok.status, 201);
    assert.match(tok.body.webcalUrl, /^webcal:/);
    feedUrl = new URL(tok.body.feedUrl);
    const res = await fetch(feedUrl);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/calendar/);
    const text = await res.text();
    assert.match(text, /BEGIN:VCALENDAR/);
    assert.match(text, /X-WR-CALNAME:CRM: jo/);
    const bad = await fetch(`${base}/api/calendar/feed.ics?token=wrong`);
    assert.equal(bad.status, 401);
  });

  await t.test('importing an .ics file creates appointments once per UID', async () => {
    const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:ext-1\r\nDTSTART:20301211T010000Z\r\nDTEND:20301211T020000Z\r\nSUMMARY:Imported viewing\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
    const first = await call('POST', '/api/calendar/import', { key: jo.apiKey, raw: ics, type: 'text/calendar' });
    assert.deepEqual([first.body.created, first.body.skipped], [1, 0]);
    const second = await call('POST', '/api/calendar/import', { key: jo.apiKey, raw: ics, type: 'text/calendar' });
    assert.deepEqual([second.body.created, second.body.skipped], [0, 1]);
  });

  await t.test('provider connections are off by default and refuse to start', async () => {
    const list = await call('GET', '/api/calendar/connections', { key: jo.apiKey });
    assert.deepEqual(list.body.data.map((c) => [c.provider, c.enabled, c.connected]), [['google', false, false], ['outlook', false, false]]);
    assert.equal((await call('GET', '/api/calendar/connections/google/start', { key: jo.apiKey })).status, 503);
    const sync = await call('POST', '/api/calendar/sync', { key: jo.apiKey });
    assert.equal(sync.status, 200);
    assert.deepEqual(sync.body.results, []);
  });

  await t.test('the OAuth callback rejects a missing or forged state', async () => {
    const res = await call('GET', '/api/calendar/connections/google/callback?code=abc&state=forged.value');
    assert.equal(res.status, 400);
  });

  await t.test('audit log records calendar writes', async () => {
    const actions = (await AuditLog.find({ action: /^calendar\./ }).lean()).map((a) => a.action);
    assert.ok(actions.includes('calendar.create'));
    assert.ok(actions.includes('calendar.import'));
  });

  await new Promise((r) => server.close(r));
  await mongoose.disconnect();
});
