'use strict';

// Integration tests. Need a MongoDB. Set TEST_MONGODB_URI (docker compose sets it for you).
// They are skipped when it is not set, so unit tests still run without a database.
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const URI = process.env.TEST_MONGODB_URI;
const ADMIN = 'test-admin-token';
process.env.ADMIN_TOKEN = ADMIN;

const skip = !URI && 'TEST_MONGODB_URI not set';

test('API integration', { skip }, async (t) => {
  const config = require('../src/config');
  config.adminToken = ADMIN;
  const { createApp } = require('../src/app');
  const { Agent, Property, Lead, Deal, Buyer, Inspection, ScoringRule, AssignmentRule, AssignmentCursor, Session, AuditLog, MatchAlert } = require('../src/models');

  await mongoose.connect(URI, { dbName: 'crm_test' });
  await Promise.all([
    Agent.deleteMany({}), Property.deleteMany({}), Lead.deleteMany({}), Deal.deleteMany({}), Buyer.deleteMany({}), Inspection.deleteMany({}),
    ScoringRule.deleteMany({}), AssignmentRule.deleteMany({}), AssignmentCursor.deleteMany({}),
    Session.deleteMany({}), AuditLog.deleteMany({}), MatchAlert.deleteMany({}),
  ]);
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;

  const call = async (method, path, { body, key, admin } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = `Bearer ${key}`;
    if (admin) headers['X-Admin-Token'] = ADMIN;
    const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };

  const mk = async (name) => (await call('POST', '/api/agents', {
    admin: true, body: { name, email: `${name}@example.com`, agency: 'Test Agency' },
  })).body;

  const listing = await mk('lister');
  const buyer = await mk('buyer');
  const manager = await mk('manager');
  const stranger = await mk('stranger');

  await t.test('agent creation requires the admin token', async () => {
    const res = await call('POST', '/api/agents', { body: { name: 'x', email: 'x@example.com' } });
    assert.equal(res.status, 401);
  });

  await t.test('agent API key authenticates and is required', async () => {
    assert.equal((await call('GET', '/api/properties')).status, 401);
    assert.equal((await call('GET', '/api/properties', { key: 'wrong' })).status, 401);
    assert.equal((await call('GET', '/api/agents/me', { key: listing.apiKey })).body.name, 'lister');
  });

  let propertyId;
  await t.test('agent creates a property and it is validated', async () => {
    const bad = await call('POST', '/api/properties', { key: listing.apiKey, body: { address: '', postcode: '1' } });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.details.address);

    const ok = await call('POST', '/api/properties', {
      key: listing.apiKey,
      body: {
        address: '10 Crown St', suburb: 'Surry Hills', postcode: '2010', listingType: 'sale',
        propertyType: 'apartment', price: 900000, bedrooms: 2, bathrooms: 1, parking: 1, lat: -33.88, lng: 151.21,
      },
    });
    assert.equal(ok.status, 201);
    propertyId = ok.body._id;
  });

  await t.test('website search returns only public listings', async () => {
    const res = await call('GET', '/api/public/properties?suburb=surry%20hills');
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 1);
    assert.equal(res.body.data[0].listingAgent, undefined);
  });

  await t.test('a stranger cannot read or edit the property until it is shared', async () => {
    assert.equal((await call('GET', `/api/properties/${propertyId}`, { key: stranger.apiKey })).status, 403);
    assert.equal((await call('PATCH', `/api/properties/${propertyId}`, { key: stranger.apiKey, body: { price: 1 } })).status, 403);
  });

  await t.test('only the listing agent can share; sharing grants read access', async () => {
    const notOwner = await call('POST', `/api/properties/${propertyId}/share`, { key: buyer.apiKey, body: { agentIds: [stranger.id] } });
    assert.equal(notOwner.status, 403);
    const shared = await call('POST', `/api/properties/${propertyId}/share`, { key: listing.apiKey, body: { agentIds: [buyer.id] } });
    assert.equal(shared.status, 200);
    assert.equal((await call('GET', `/api/properties/${propertyId}`, { key: buyer.apiKey })).status, 200);
    assert.equal((await call('GET', '/api/properties', { key: buyer.apiKey })).body.total, 1);
  });

  await t.test('listing agent appoints a manager who can then edit', async () => {
    const asManager = await call('PATCH', `/api/properties/${propertyId}`, { key: listing.apiKey, body: { managingAgentId: manager.id } });
    assert.equal(asManager.status, 200);
    const edit = await call('PATCH', `/api/properties/${propertyId}`, { key: manager.apiKey, body: { price: 910000 } });
    assert.equal(edit.status, 200);
    assert.equal(edit.body.price, 910000);
  });

  let buyerId;
  await t.test('listing agent records a buyer and invalid buyers are rejected', async () => {
    const bad = await call('POST', '/api/buyers', { key: listing.apiKey, body: { name: 'X', email: 'x@example.com', intent: 'sell', minPrice: 5, maxPrice: 1 } });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.details.intent);
    assert.ok(bad.body.details.maxPrice);

    const ok = await call('POST', '/api/buyers', {
      key: listing.apiKey,
      body: {
        name: 'Priya', email: 'priya@example.com', intent: 'buy', minPrice: 900000, maxPrice: 1300000,
        minBedrooms: 2, suburbs: ['Surry Hills'], propertyTypes: ['apartment'], financeStatus: 'pre_approved',
      },
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.owner, listing.id);
    buyerId = ok.body._id;
  });

  await t.test('buyers are visible only to their owner and assigned agent', async () => {
    assert.equal((await call('GET', `/api/buyers/${buyerId}`, { key: stranger.apiKey })).status, 403);
    assert.equal((await call('GET', `/api/buyers/${buyerId}`, { key: listing.apiKey })).status, 200);
    assert.equal((await call('PATCH', `/api/buyers/${buyerId}`, { key: buyer.apiKey, body: { maxPrice: 1 } })).status, 403);
  });

  await t.test('owner can reassign a buyer to another agent who can then see them', async () => {
    const res = await call('PATCH', `/api/buyers/${buyerId}`, { key: listing.apiKey, body: { assignedAgentId: buyer.id } });
    assert.equal(res.status, 200);
    assert.equal((await call('GET', `/api/buyers/${buyerId}`, { key: buyer.apiKey })).status, 200);
    assert.equal((await call('GET', '/api/buyers', { key: buyer.apiKey })).body.total, 1);
  });

  await t.test('reverse match: property shows the buyers who suit it, only to agents with access', async () => {
    assert.equal((await call('GET', `/api/properties/${propertyId}/matches`, { key: stranger.apiKey })).status, 403);
    const res = await call('GET', `/api/properties/${propertyId}/matches`, { key: listing.apiKey });
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 1);
    assert.equal(res.body.data[0].buyer._id, buyerId);
    assert.equal(res.body.data[0].score, 100);
    assert.ok(res.body.data[0].reasons.includes('Pre-approved'));
  });

  await t.test('buyer match: buyer shows properties from listings the agent can access', async () => {
    assert.equal((await call('GET', `/api/buyers/${buyerId}/matches`, { key: stranger.apiKey })).status, 403);
    const res = await call('GET', `/api/buyers/${buyerId}/matches`, { key: buyer.apiKey });
    assert.equal(res.status, 200);
    assert.equal(res.body.total, 1);
    assert.equal(res.body.data[0].property._id, propertyId);
    assert.equal(res.body.data[0].score, 100);
  });

  await t.test('a rental buyer is never matched to a sale listing', async () => {
    const rent = await call('POST', '/api/buyers', { key: listing.apiKey, body: { name: 'Renter', email: 'renter@example.com', intent: 'rent' } });
    assert.equal(rent.status, 201);
    const res = await call('GET', `/api/buyers/${rent.body._id}/matches`, { key: listing.apiKey });
    assert.equal(res.body.total, 0);
  });

  let openInspectionId;
  await t.test('agent schedules open for inspection; end must follow start', async () => {
    const past = new Date(Date.now() - 3 * 3600e3).toISOString();
    const earlier = new Date(Date.now() - 2 * 3600e3).toISOString();
    const bad = await call('POST', '/api/inspections', { key: listing.apiKey, body: { propertyId, startsAt: earlier, endsAt: past } });
    assert.equal(bad.status, 400);
    const forbiddenRes = await call('POST', '/api/inspections', { key: buyer.apiKey, body: { propertyId, startsAt: past, endsAt: earlier } });
    assert.equal(forbiddenRes.status, 403);
    const open = new Date(Date.now() - 3600e3).toISOString();
    const close = new Date(Date.now() + 3600e3).toISOString();
    const ok = await call('POST', '/api/inspections', { key: listing.apiKey, body: { propertyId, startsAt: open, endsAt: close } });
    assert.equal(ok.status, 201);
    openInspectionId = ok.body._id;
  });

  await t.test('QR code endpoint returns a check-in link and an SVG', async () => {
    const res = await call('GET', `/api/properties/${propertyId}/qr`, { key: listing.apiKey });
    assert.equal(res.status, 200);
    assert.match(res.body.url, /checkin\.html\?listing=/);
    assert.match(res.body.svg, /<svg/);
    assert.equal((await call('GET', `/api/properties/${propertyId}/qr`, { key: stranger.apiKey })).status, 403);
  });

  await t.test('public check-in creates a buyer for the listing agent and logs attendance', async () => {
    const res = await call('POST', `/api/public/properties/${propertyId}/checkin`, {
      body: { name: 'Sam Visitor', email: 'Sam@Example.com', financeStatus: 'pre_approved' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.inspectionId, openInspectionId);
    const inspection = await Inspection.findById(openInspectionId).lean();
    assert.equal(inspection.attendees.length, 1);
    const b = await Buyer.findOne({ email: 'sam@example.com' }).lean();
    assert.equal(String(b.owner), listing.id);
    assert.equal(b.financeStatus, 'pre_approved');
    assert.deepEqual(b.suburbs, ['Surry Hills']);
  });

  await t.test('repeat check-in reuses the buyer and records a second attendance', async () => {
    const res = await call('POST', `/api/public/properties/${propertyId}/checkin`, { body: { name: 'Sam Visitor', email: 'sam@example.com' } });
    assert.equal(res.status, 201);
    assert.equal(await Buyer.countDocuments({ email: 'sam@example.com' }), 1);
    assert.equal((await Inspection.findById(openInspectionId).lean()).attendees.length, 2);
  });

  await t.test('check-in is refused when no inspection is open', async () => {
    const past = new Date(Date.now() - 5 * 3600e3).toISOString();
    const later = new Date(Date.now() - 4 * 3600e3).toISOString();
    await call('POST', '/api/inspections', { key: listing.apiKey, body: { propertyId, startsAt: past, endsAt: later } });
    await Inspection.updateOne({ _id: openInspectionId }, { startsAt: new Date(Date.now() - 9 * 3600e3), endsAt: new Date(Date.now() - 8 * 3600e3) });
    const res = await call('POST', `/api/public/properties/${propertyId}/checkin`, { body: { name: 'Late', email: 'late@example.com' } });
    assert.equal(res.status, 409);
  });

  let leadId;
  await t.test('website enquiry creates a lead assigned to the listing agent', async () => {
    const res = await call('POST', '/api/public/enquiries', {
      body: { name: 'Sam', email: 'sam@example.com', message: 'Keen to inspect', propertyId, intent: 'buy' },
    });
    assert.equal(res.status, 201);
    leadId = res.body.id;
    const lead = await Lead.findById(leadId);
    assert.equal(String(lead.assignedAgent), listing.id);
  });

  await t.test('invalid enquiry is rejected', async () => {
    const res = await call('POST', '/api/public/enquiries', { body: { name: '', email: 'bad', message: '' } });
    assert.equal(res.status, 400);
    assert.ok(res.body.details.email);
  });

  await t.test('agent can update lead status and add a note', async () => {
    const res = await call('PATCH', `/api/leads/${leadId}`, { key: listing.apiKey, body: { status: 'contacted', note: 'Called' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'contacted');
    assert.equal(res.body.notes.length, 1);
  });

  let dealId;
  await t.test('recording a sale splits commission across listing, selling and manager', async () => {
    const res = await call('POST', '/api/deals', {
      key: listing.apiKey,
      body: { propertyId, price: 1000000, sellingAgentId: buyer.id },
    });
    assert.equal(res.status, 201);
    dealId = res.body._id;
    assert.equal(res.body.commissionTotal, 25000);
    const byRole = Object.fromEntries(res.body.shares.map((s) => [s.role, s.amount]));
    assert.deepEqual(byRole, { listing: 12500, selling: 7500, manager: 5000 });
    const prop = await Property.findById(propertyId);
    assert.equal(prop.status, 'sold');
  });

  await t.test('commission summary reflects each agent share', async () => {
    const mine = await call('GET', `/api/agents/${buyer.id}/commissions`, { key: buyer.apiKey });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.total, 7500);
    assert.equal(mine.body.byRole.selling, 7500);
    assert.equal(mine.body.deals[0].dealId, dealId);
    const other = await call('GET', `/api/agents/${listing.id}/commissions`, { key: buyer.apiKey });
    assert.equal(other.status, 403);
  });

  await t.test('health endpoint reports database state', async () => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
  });

  await t.test('enquiry is scored by default rules and kept with the listing agent when no assignment rule exists', async () => {
    const res = await call('POST', '/api/public/enquiries', {
      body: { name: 'Hot Lead', email: 'hot@example.com', phone: '0400 111 222', message: 'Can we inspect this pre-approved?', propertyId, intent: 'buy' },
    });
    assert.equal(res.status, 201);
    const lead = await Lead.findById(res.body.id).lean();
    assert.ok(lead.score >= 70, `score was ${lead.score}`);
    assert.equal(lead.scoreBand, 'hot');
    assert.equal(String(lead.assignedAgent), listing.id);
  });

  await t.test('admin manages scoring rules and recalculation re-scores leads', async () => {
    assert.equal((await call('GET', '/api/automation/scoring-rules', { key: listing.apiKey })).status, 401);
    const rule = await call('POST', '/api/automation/scoring-rules', {
      admin: true, body: { field: 'email', op: 'contains', value: 'example', weight: 50, label: 'Example mail' },
    });
    assert.equal(rule.status, 201);
    const recalc = await call('POST', '/api/automation/recalculate-scores', { admin: true });
    assert.equal(recalc.status, 200);
    assert.ok(recalc.body.updated >= 2);
    assert.equal((await call('DELETE', `/api/automation/scoring-rules/${rule.body._id}`, { admin: true })).status, 204);
  });

  await t.test('round robin assignment rule spreads enquiries across the pool', async () => {
    const rule = await call('POST', '/api/automation/assignment-rules', {
      admin: true, body: { name: 'Round robin', strategy: 'round_robin', pool: [buyer.id, manager.id], priority: 1 },
    });
    assert.equal(rule.status, 201);
    const assigned = [];
    for (const n of [1, 2]) {
      const res = await call('POST', '/api/public/enquiries', {
        body: { name: `RR ${n}`, email: `rr${n}@example.com`, message: 'Info please', propertyId },
      });
      assigned.push(String((await Lead.findById(res.body.id).lean()).assignedAgent));
    }
    assert.deepEqual(assigned.sort(), [buyer.id, manager.id].sort());
  });

  await t.test('invalid assignment rule is rejected', async () => {
    const res = await call('POST', '/api/automation/assignment-rules', { admin: true, body: { name: '', strategy: 'fixed', priority: 1 } });
    assert.equal(res.status, 400);
    assert.ok(res.body.details.fixedAgentId);
  });

  let sessionToken;
  await t.test('admin sets a password, then the agent can sign in and gets a working session', async () => {
    const set = await call('PATCH', `/api/auth/users/${buyer.id}`, { admin: true, body: { password: 'buyer-pass-1' } });
    assert.equal(set.status, 200);
    const bad = await call('POST', '/api/auth/login', { body: { email: 'buyer@example.com', password: 'nope-nope' } });
    assert.equal(bad.status, 401);
    const ok = await call('POST', '/api/auth/login', { body: { email: 'buyer@example.com', password: 'buyer-pass-1' } });
    assert.equal(ok.status, 200);
    sessionToken = ok.body.token;
    const me = await call('GET', '/api/agents/me', { key: sessionToken });
    assert.equal(me.body.name, 'buyer');
  });

  await t.test('logout ends the session but not the API key', async () => {
    assert.equal((await call('POST', '/api/auth/logout', { key: sessionToken })).status, 204);
    assert.equal((await call('GET', '/api/agents/me', { key: sessionToken })).status, 401);
    assert.equal((await call('GET', '/api/agents/me', { key: buyer.apiKey })).status, 200);
  });

  await t.test('viewer role can read but not write', async () => {
    assert.equal((await call('PATCH', `/api/auth/users/${stranger.id}`, { admin: true, body: { role: 'viewer' } })).status, 200);
    assert.equal((await call('GET', '/api/properties', { key: stranger.apiKey })).status, 200);
    const write = await call('POST', '/api/buyers', { key: stranger.apiKey, body: { name: 'W', email: 'w@example.com', intent: 'buy' } });
    assert.equal(write.status, 403);
    await call('PATCH', `/api/auth/users/${stranger.id}`, { admin: true, body: { role: 'agent' } });
  });

  await t.test('admin user update rejects an unknown role and a short password', async () => {
    const res = await call('PATCH', `/api/auth/users/${buyer.id}`, { admin: true, body: { role: 'god', password: 'x' } });
    assert.equal(res.status, 400);
    assert.ok(res.body.details.role && res.body.details.password);
  });

  await t.test('audit log records writes and is visible only to principals', async () => {
    assert.equal((await call('GET', '/api/audit-logs', { key: listing.apiKey })).status, 403);
    await call('PATCH', `/api/auth/users/${manager.id}`, { admin: true, body: { role: 'principal' } });
    const logins = await call('GET', '/api/audit-logs?action=login.failed', { key: manager.apiKey });
    assert.equal(logins.status, 200);
    assert.ok(logins.body.total >= 1);
    const created = await call('GET', `/api/audit-logs?entityType=Property&action=property.create`, { key: manager.apiKey });
    assert.ok(created.body.total >= 1);
    assert.equal(String(created.body.data[0].actor), listing.id);
  });

  await t.test('listing agent queues match alerts once per buyer and listing', async () => {
    const created = await call('POST', '/api/properties', {
      key: listing.apiKey,
      body: {
        address: '22 Alert Rd', suburb: 'Surry Hills', postcode: '2010', listingType: 'sale',
        propertyType: 'apartment', price: 1000000, bedrooms: 2, bathrooms: 1, parking: 1,
      },
    });
    const alertPropertyId = created.body._id;
    const first = await call('POST', `/api/properties/${alertPropertyId}/match-alerts`, { key: listing.apiKey });
    assert.equal(first.status, 201);
    assert.ok(first.body.queued >= 1, JSON.stringify(first.body));
    const again = await call('POST', `/api/properties/${alertPropertyId}/match-alerts`, { key: listing.apiKey });
    assert.equal(again.body.queued, 0);
    assert.ok(again.body.skipped >= 1);
    const alert = await MatchAlert.findOne({ property: alertPropertyId }).lean();
    assert.equal(alert.status, 'queued');
    assert.match(alert.subject, /22 Alert Rd/);
    assert.equal(await MatchAlert.countDocuments({ property: alertPropertyId }), first.body.queued);
  });

  await t.test('an agent who only has shared access cannot queue alerts', async () => {
    const res = await call('POST', `/api/properties/${propertyId}/match-alerts`, { key: buyer.apiKey });
    assert.equal(res.status, 403);
  });

  await t.test('REAXML feed needs the feed token and lists live listings only', async () => {
    config.feedToken = 'feed-test-token';
    assert.equal((await fetch(`${base}/api/feeds/reaxml?token=nope`)).status, 401);
    const res = await fetch(`${base}/api/feeds/reaxml?token=feed-test-token`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /xml/);
    const xml = await res.text();
    assert.match(xml, /22 Alert Rd/);
    assert.doesNotMatch(xml, new RegExp(propertyId)); // this listing was sold by the deal test
  });

  await t.test('publish is refused while portal publishing is disabled', async () => {
    const created = await call('POST', '/api/properties', {
      key: listing.apiKey,
      body: { address: '5 Portal Ln', suburb: 'Surry Hills', postcode: '2010', listingType: 'sale', propertyType: 'house', price: 1200000 },
    });
    const res = await call('POST', `/api/properties/${created.body._id}/publish`, { key: listing.apiKey });
    assert.equal(res.status, 503);
    assert.equal((await call('GET', `/api/properties/${created.body._id}/publish-status`, { key: listing.apiKey })).body.publish.status, 'unpublished');
  });

  await t.test('publish sends the listing to the endpoint and records the result', async () => {
    const http = require('node:http');
    const hits = [];
    const mock = http.createServer((req, res) => {
      hits.push({ method: req.method, auth: req.headers.authorization });
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'rea-test-1' }));
    });
    await new Promise((r) => mock.listen(0, '127.0.0.1', r));
    const created = await call('POST', '/api/properties', {
      key: listing.apiKey,
      body: { address: '6 Publish Pl', suburb: 'Surry Hills', postcode: '2010', listingType: 'sale', propertyType: 'house', price: 1300000 },
    });
    const savedPortal = { ...config.portal };
    Object.assign(config.portal, { enabled: true, url: `http://127.0.0.1:${mock.address().port}/listings/{id}`, token: 'mock-token' });
    try {
      const res = await call('POST', `/api/properties/${created.body._id}/publish`, { key: listing.apiKey });
      assert.equal(res.status, 200);
      assert.equal(res.body.publish.status, 'published');
      assert.equal(res.body.publish.externalId, 'rea-test-1');
      assert.equal(hits.length, 1);
      assert.equal(hits[0].method, 'PUT');
      assert.equal(hits[0].auth, 'Bearer mock-token');
      const status = await call('GET', `/api/properties/${created.body._id}/publish-status`, { key: listing.apiKey });
      assert.equal(status.body.publish.status, 'published');
    } finally {
      Object.assign(config.portal, savedPortal);
      await new Promise((r) => mock.close(r));
    }
  });

  await t.test('a failed publish is recorded with the error', async () => {
    const http = require('node:http');
    const mock = http.createServer((req, res) => { res.writeHead(500); res.end('down'); });
    await new Promise((r) => mock.listen(0, '127.0.0.1', r));
    const created = await call('POST', '/api/properties', {
      key: listing.apiKey,
      body: { address: '7 Fail St', suburb: 'Surry Hills', postcode: '2010', listingType: 'sale', propertyType: 'house', price: 1100000 },
    });
    const savedPortal = { ...config.portal };
    Object.assign(config.portal, { enabled: true, url: `http://127.0.0.1:${mock.address().port}/listings/{id}`, token: 'mock-token' });
    try {
      const res = await call('POST', `/api/properties/${created.body._id}/publish`, { key: listing.apiKey });
      assert.equal(res.status, 502);
      assert.equal(res.body.publish.status, 'failed');
      assert.match(res.body.publish.lastError, /500/);
    } finally {
      Object.assign(config.portal, savedPortal);
      await new Promise((r) => mock.close(r));
    }
  });

  await t.test('sold listings cannot be published and other agents cannot publish', async () => {
    assert.equal((await call('POST', `/api/properties/${propertyId}/publish`, { key: listing.apiKey })).status, 409);
    const created = await call('POST', '/api/properties', {
      key: listing.apiKey,
      body: { address: '8 Owner Way', suburb: 'Surry Hills', postcode: '2010', listingType: 'sale', propertyType: 'house', price: 1000000 },
    });
    assert.equal((await call('POST', `/api/properties/${created.body._id}/publish`, { key: stranger.apiKey })).status, 403);
  });

  server.close();
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});
