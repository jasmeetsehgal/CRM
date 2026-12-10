'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { publishListing, PortalError } = require('../src/services/portal-publish');

const listing = {
  _id: '64b0000000000000000000ee', address: '22 Alert Rd', suburb: 'Surry Hills', postcode: '2010', state: 'NSW',
  listingType: 'sale', propertyType: 'apartment', price: 1000000, bedrooms: 2, bathrooms: 1, parking: 1, status: 'active', isPublic: true,
};
const enabled = (over = {}) => ({
  enabled: true, url: 'https://portal.example.test/listings/{id}', token: 'tok-123', method: 'PUT', timeoutMs: 2000, ...over,
});

test('nothing is sent when publishing is disabled', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; return new Response('{}'); };
  await assert.rejects(publishListing(listing, { config: enabled({ enabled: false }), fetchImpl }),
    (err) => err instanceof PortalError && err.status === 503);
  assert.equal(called, false);
});

test('publishing needs an endpoint and a token', async () => {
  await assert.rejects(publishListing(listing, { config: enabled({ url: '' }), fetchImpl: async () => new Response('') }), PortalError);
  await assert.rejects(publishListing(listing, { config: enabled({ token: '' }), fetchImpl: async () => new Response('') }), PortalError);
});

test('publish sends REAXML with the bearer token to the listing URL', async () => {
  let seen;
  const fetchImpl = async (url, opts) => {
    seen = { url, opts };
    return new Response(JSON.stringify({ id: 'rea-42' }), { status: 201 });
  };
  const out = await publishListing(listing, { config: enabled(), fetchImpl });
  assert.equal(out.externalId, 'rea-42');
  assert.equal(seen.url, `https://portal.example.test/listings/${listing._id}`);
  assert.equal(seen.opts.method, 'PUT');
  assert.equal(seen.opts.headers.Authorization, 'Bearer tok-123');
  assert.equal(seen.opts.headers['Content-Type'], 'application/xml');
  assert.match(seen.opts.body, /<uniqueID>64b0000000000000000000ee<\/uniqueID>/);
  assert.match(seen.opts.body, /<street>22 Alert Rd<\/street>/);
});

test('a non-2xx response becomes a PortalError carrying the status and body', async () => {
  const fetchImpl = async () => new Response('bad token', { status: 401 });
  await assert.rejects(publishListing(listing, { config: enabled(), fetchImpl }),
    (err) => err instanceof PortalError && err.status === 502 && /401/.test(err.message) && /bad token/.test(err.message));
});

test('a mock portal endpoint receives the publish request end to end', async () => {
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body });
      res.writeHead(201, { 'Content-Type': 'application/json', Location: '/listings/mock-7' });
      res.end('{}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const out = await publishListing(listing, {
      config: enabled({ url: `http://127.0.0.1:${port}/api/listings/{id}` }),
    });
    assert.equal(out.externalId, '/listings/mock-7');
    assert.equal(received.length, 1);
    assert.equal(received[0].method, 'PUT');
    assert.equal(received[0].url, `/api/listings/${listing._id}`);
    assert.equal(received[0].auth, 'Bearer tok-123');
    assert.match(received[0].body, /<residential>/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
