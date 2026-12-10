'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { findOpenInspection, buyerDefaultsForListing } = require('../src/services/inspection');
const { validateInspection, validateCheckin } = require('../src/services/validate');
const { checkinUrl, qrSvg } = require('../src/services/qr');

const ID = '64b000000000000000000001';
const now = new Date('2026-12-10T03:00:00Z');
const ins = (startsAt, endsAt, name) => ({ name, startsAt: new Date(startsAt), endsAt: new Date(endsAt) });

test('findOpenInspection returns the inspection whose window contains now', () => {
  const list = [ins('2026-12-10T01:00:00Z', '2026-12-10T02:00:00Z', 'past'), ins('2026-12-10T02:30:00Z', '2026-12-10T04:00:00Z', 'open')];
  assert.equal(findOpenInspection(list, now).name, 'open');
});

test('findOpenInspection returns null when nothing is open', () => {
  assert.equal(findOpenInspection([ins('2026-12-11T10:00:00Z', '2026-12-11T11:00:00Z', 'later')], now), null);
  assert.equal(findOpenInspection([], now), null);
});

test('findOpenInspection picks the latest start when windows overlap', () => {
  const list = [ins('2026-12-10T01:00:00Z', '2026-12-10T05:00:00Z', 'early'), ins('2026-12-10T02:00:00Z', '2026-12-10T05:00:00Z', 'late')];
  assert.equal(findOpenInspection(list, now).name, 'late');
});

test('buyer defaults follow the listing: sale gives buy, lease gives rent', () => {
  const sale = buyerDefaultsForListing({ listingType: 'sale', suburb: 'Newtown', propertyType: 'apartment' });
  assert.deepEqual(sale, { intent: 'buy', suburbs: ['Newtown'], propertyTypes: ['apartment'] });
  assert.equal(buyerDefaultsForListing({ listingType: 'lease', suburb: 'Bondi', propertyType: 'studio' }).intent, 'rent');
});

test('inspection validation requires a property id and an end after the start', () => {
  assert.deepEqual(validateInspection({ propertyId: ID, startsAt: '2026-12-10T01:00:00Z', endsAt: '2026-12-10T02:00:00Z' }), {});
  assert.ok(validateInspection({ propertyId: 'bad', startsAt: '2026-12-10T01:00:00Z', endsAt: '2026-12-10T02:00:00Z' }).propertyId);
  assert.ok(validateInspection({ propertyId: ID, startsAt: '2026-12-10T02:00:00Z', endsAt: '2026-12-10T01:00:00Z' }).endsAt);
  assert.ok(validateInspection({ propertyId: ID, startsAt: 'nope', endsAt: '2026-12-10T01:00:00Z' }).startsAt);
});

test('check-in validation requires name and email, and checks finance status', () => {
  assert.deepEqual(validateCheckin({ name: 'Sam', email: 'sam@example.com', financeStatus: 'cash' }), {});
  const errors = validateCheckin({ name: '', email: 'bad', financeStatus: 'loan' });
  assert.ok(errors.name && errors.email && errors.financeStatus);
});

test('QR points at the check-in page and renders an SVG', async () => {
  assert.equal(checkinUrl('https://crm.example.com/', ID), `https://crm.example.com/checkin.html?listing=${ID}`);
  const svg = await qrSvg(checkinUrl('https://crm.example.com', ID));
  assert.match(svg, /<svg/);
});
