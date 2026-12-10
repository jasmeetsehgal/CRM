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
  const { Agent, Property, Lead, Deal } = require('../src/models');

  await mongoose.connect(URI, { dbName: 'crm_test' });
  await Promise.all([Agent.deleteMany({}), Property.deleteMany({}), Lead.deleteMany({}), Deal.deleteMany({})]);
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

  server.close();
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
});
