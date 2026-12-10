'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { scorePair, matchPropertiesForBuyer, matchBuyersForProperty } = require('../src/services/match');

const buyer = (over = {}) => ({
  intent: 'buy', minPrice: 1000000, maxPrice: 1200000, minBedrooms: 2,
  suburbs: ['Newtown'], propertyTypes: ['apartment'], financeStatus: 'none', ...over,
});
const listing = (over = {}) => ({
  listingType: 'sale', price: 1100000, suburb: 'Newtown', bedrooms: 2, propertyType: 'apartment', status: 'active', ...over,
});

test('a perfect fit scores 100 with every reason', () => {
  const m = scorePair(buyer(), listing());
  assert.equal(m.score, 100);
  assert.ok(m.reasons.includes('Price within budget'));
  assert.ok(m.reasons.includes('Wanted suburb'));
});

test('budget bands: exact +40, within 15% +28, within 30% +12, outside 0', () => {
  const b = buyer({ minPrice: 1000000, maxPrice: 1000000, suburbs: [], propertyTypes: [], minBedrooms: 0 });
  // Only budget varies. Suburb, type and bedrooms give 15 + 15 + 15 when unset.
  const base = 45;
  assert.equal(scorePair(b, listing({ price: 1000000, bedrooms: 0 })).score, 40 + base);
  assert.equal(scorePair(b, listing({ price: 1100000, bedrooms: 0 })).score, 28 + base); // 10% over
  assert.equal(scorePair(b, listing({ price: 1250000, bedrooms: 0 })).score, 12 + base); // 25% over
  assert.equal(scorePair(b, listing({ price: 2000000, bedrooms: 0 })).score, 0 + base);
});

test('open budget (no min or max) earns the 15 point budget score', () => {
  const m = scorePair(buyer({ minPrice: undefined, maxPrice: undefined }), listing({ price: 9e9 }));
  assert.ok(m.reasons.includes('Open budget'));
});

test('suburb: listed suburb +30, other suburb 0, no preference +15, case-insensitive', () => {
  assert.equal(scorePair(buyer({ suburbs: ['newtown'] }), listing()).reasons.includes('Wanted suburb'), true);
  const other = scorePair(buyer(), listing({ suburb: 'Bondi' }));
  assert.equal(other.reasons.includes('Wanted suburb'), false);
  assert.equal(other.score, 100 - 30);
  assert.equal(scorePair(buyer({ suburbs: [] }), listing({ suburb: 'Bondi' })).score, 100 - 15);
});

test('bedrooms: enough +15, one short +5, further short 0', () => {
  assert.equal(scorePair(buyer({ minBedrooms: 3 }), listing({ bedrooms: 3 })).score, 100);
  assert.equal(scorePair(buyer({ minBedrooms: 3 }), listing({ bedrooms: 2 })).score, 90);
  assert.equal(scorePair(buyer({ minBedrooms: 3 }), listing({ bedrooms: 1 })).score, 85);
});

test('property type: wanted +15, unwanted 0, no preference +15', () => {
  assert.equal(scorePair(buyer(), listing({ propertyType: 'house' })).score, 85);
  assert.equal(scorePair(buyer({ propertyTypes: [] }), listing({ propertyType: 'house' })).score, 100);
});

test('pre-approved and cash buyers get a +5 readiness bonus, capped at 100', () => {
  const weak = scorePair(buyer({ financeStatus: 'subject_to_finance' }), listing({ suburb: 'Bondi', propertyType: 'house' }));
  const cash = scorePair(buyer({ financeStatus: 'cash' }), listing({ suburb: 'Bondi', propertyType: 'house' }));
  assert.equal(cash.score - weak.score, 5);
  assert.ok(cash.reasons.includes('Cash buyer'));
  assert.equal(scorePair(buyer({ financeStatus: 'pre_approved' }), listing()).score, 100);
});

test('wrong kind of listing never matches: buy buyers only see sales, rent buyers only see leases', () => {
  assert.equal(scorePair(buyer(), listing({ listingType: 'lease' })), null);
  assert.equal(scorePair(buyer({ intent: 'rent' }), listing({ listingType: 'sale' })), null);
  assert.notEqual(scorePair(buyer({ intent: 'rent' }), listing({ listingType: 'lease' })), null);
});

test('matchPropertiesForBuyer filters by status and minScore, sorts best first', () => {
  const props = [
    listing({ suburb: 'Bondi', propertyType: 'house', price: 5e6, bedrooms: 0, status: 'active' }),
    listing({ id: 'best' }),
    listing({ id: 'sold', status: 'sold' }),
    listing({ id: 'good', suburb: 'Bondi' }),
  ];
  const out = matchPropertiesForBuyer(buyer(), props, 25);
  assert.deepEqual(out.map((m) => m.property.id), ['best', 'good']);
  assert.ok(out[0].score >= out[1].score);
  assert.ok(out.every((m) => m.property.status !== 'sold'));
});

test('matchBuyersForProperty returns nothing for a sold property and ranks buyers', () => {
  const buyers = [buyer({ name: 'A', financeStatus: 'cash' }), buyer({ name: 'B', intent: 'rent' }), buyer({ name: 'C', suburbs: ['Bondi'] })];
  const ranked = matchBuyersForProperty(listing(), buyers, 25);
  assert.equal(ranked[0].buyer.name, 'A');
  assert.ok(!ranked.some((m) => m.buyer.name === 'B'));
  assert.deepEqual(matchBuyersForProperty(listing({ status: 'sold' }), buyers, 0), []);
});
