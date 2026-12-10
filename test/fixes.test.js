'use strict';

// Unit tests for the fixes in this change: blank optional phone, seed addresses that match their suburb,
// and the public listings page no longer carrying the agent key or inline script handlers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { validateEnquiry, validateBuyer, validateCheckin } = require('../src/services/validate');
const { SUBURBS, STREETS_BY_SUBURB } = require('../scripts/data/sydney');
const { buildProperties } = require('../scripts/data/generate');

const enquiry = (extra = {}) => ({ name: 'Ana Ruiz', email: 'ana@example.com', message: 'Is it still available?', ...extra });

test('an enquiry with a blank phone passes validation (the listings form sends phone="")', () => {
  assert.deepEqual(validateEnquiry(enquiry({ phone: '' })), {});
  assert.deepEqual(validateEnquiry(enquiry({ phone: '   ' })), {});
  assert.deepEqual(validateEnquiry(enquiry({ phone: null })), {});
  assert.deepEqual(validateEnquiry(enquiry()), {}, 'a missing phone is still fine');
});

test('an enquiry with a real phone number passes, in common formats', () => {
  for (const phone of ['0412 345 678', '+61 2 9000 1001', '(02) 9000-1001']) {
    assert.deepEqual(validateEnquiry(enquiry({ phone })), {}, phone);
  }
});

test('an enquiry with a phone that is too short or has letters is rejected', () => {
  assert.equal(validateEnquiry(enquiry({ phone: '123' })).phone, 'invalid phone number');
  assert.equal(validateEnquiry(enquiry({ phone: '04ab 345 678' })).phone, 'invalid phone number');
});

test('buyer and check-in forms also accept a blank phone', () => {
  assert.equal(validateBuyer({ name: 'Ben', email: 'ben@example.com', intent: 'buy', phone: '' }).phone, undefined);
  assert.equal(validateCheckin({ name: 'Ben', email: 'ben@example.com', phone: '' }).phone, undefined);
  assert.equal(validateCheckin({ name: 'Ben', email: 'ben@example.com', phone: 'x' }).phone, 'invalid phone number');
});

test('every suburb has at least four streets to choose from', () => {
  for (const suburb of SUBURBS) {
    assert.ok(Array.isArray(STREETS_BY_SUBURB[suburb.name]), `no streets for ${suburb.name}`);
    assert.ok(STREETS_BY_SUBURB[suburb.name].length >= 4, `too few streets for ${suburb.name}`);
  }
});

test('every generated address is on a street in its own suburb, for a large sample', () => {
  const agents = [{ _id: 'a1' }, { _id: 'a2' }];
  const docs = buildProperties({ count: 300, agents, suburbs: SUBURBS, streetsBySuburb: STREETS_BY_SUBURB, features: ['Pool', 'Balcony', 'Garden'] });
  assert.equal(docs.length, 300);
  for (const doc of docs) {
    const street = doc.address.replace(/^\d+ /, '');
    assert.ok(STREETS_BY_SUBURB[doc.suburb].includes(street), `${doc.address} is not a street in ${doc.suburb}`);
    const suburb = SUBURBS.find((s) => s.name === doc.suburb);
    assert.equal(doc.postcode, suburb.postcode, `postcode for ${doc.address}`);
  }
});

test('the seed is deterministic: the same input gives the same addresses', () => {
  const args = { count: 40, agents: [{ _id: 'a' }], suburbs: SUBURBS, streetsBySuburb: STREETS_BY_SUBURB, features: ['Pool', 'Balcony'] };
  const first = buildProperties(args).map((d) => d.address);
  const second = buildProperties(args).map((d) => d.address);
  assert.deepEqual(first, second);
});

test('the public listings page keeps no agent key and no inline event handlers', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /localStorage/);
  assert.doesNotMatch(html, /crmAgentKey/);
  assert.doesNotMatch(html, /Authorization/);
  assert.doesNotMatch(html, /\sonclick=/);
  assert.match(html, /data-address="\$\{esc\(p\.address\)\}"/);
});
