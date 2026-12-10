'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { canAccess, canEdit, isListingAgent } = require('../src/services/access');
const { validateProperty, validateEnquiry } = require('../src/services/validate');

const prop = {
  listingAgent: 'L', managingAgent: 'M', sharedWith: ['S'],
};

test('listing, managing and shared agents can access', () => {
  assert.equal(canAccess(prop, 'L'), true);
  assert.equal(canAccess(prop, 'M'), true);
  assert.equal(canAccess(prop, 'S'), true);
  assert.equal(canAccess(prop, 'X'), false);
});

test('only listing and managing agents can edit; only listing agent is listing', () => {
  assert.equal(canEdit(prop, 'L'), true);
  assert.equal(canEdit(prop, 'M'), true);
  assert.equal(canEdit(prop, 'S'), false);
  assert.equal(isListingAgent(prop, 'M'), false);
});

test('property validation catches bad fields', () => {
  const errors = validateProperty({ address: '', suburb: 'Newtown', postcode: '20', listingType: 'rent', propertyType: 'castle', price: 0 });
  assert.ok(errors.address && errors.postcode && errors.listingType && errors.propertyType && errors.price);
  assert.deepEqual(validateProperty({ address: '1 George St', suburb: 'Sydney', postcode: '2000', listingType: 'sale', propertyType: 'house', price: 1200000, bedrooms: 3 }), {});
});

test('partial property validation only checks supplied fields', () => {
  assert.deepEqual(validateProperty({ price: 500000 }, { partial: true }), {});
  assert.ok(validateProperty({ price: -5 }, { partial: true }).price);
});

test('enquiry validation requires name, email and message', () => {
  const errors = validateEnquiry({ name: '', email: 'not-an-email', message: '' });
  assert.ok(errors.name && errors.email && errors.message);
  assert.deepEqual(validateEnquiry({ name: 'Sam', email: 'sam@example.com', message: 'Interested', intent: 'buy' }), {});
  assert.ok(validateEnquiry({ name: 'Sam', email: 'sam@example.com', message: 'x', intent: 'steal' }).intent);
});
