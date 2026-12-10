'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateCommission } = require('../src/services/commission');

const A = { listing: 'a1', selling: 'a2', manager: 'a3' };

test('sale uses the default 2.5% rate and splits 50/30/20', () => {
  const r = calculateCommission({ price: 1000000, type: 'sale', agents: A });
  assert.equal(r.rate, 0.025);
  assert.equal(r.total, 25000);
  assert.deepEqual(r.shares.map((s) => [s.role, s.amount]), [['listing', 12500], ['selling', 7500], ['manager', 5000]]);
});

test('shares always add up to the total, including rounding', () => {
  const r = calculateCommission({ price: 333333.33, type: 'sale', rate: 0.0333, agents: A });
  const sum = r.shares.reduce((s, x) => Math.round((s + x.amount) * 100) / 100, 0);
  assert.equal(sum, r.total);
});

test('missing roles are redistributed across present roles', () => {
  const r = calculateCommission({ price: 1000000, type: 'sale', agents: { listing: 'a1', selling: 'a2' } });
  // Weights 50 and 30 are scaled to 62.5% and 37.5% of the 25,000 total.
  assert.deepEqual(r.shares.map((s) => [s.role, s.amount]), [['listing', 15625], ['selling', 9375]]);
});

test('lease uses the default lease rate on annual rent', () => {
  const r = calculateCommission({ price: 52000, type: 'lease', agents: { listing: 'a1' } });
  assert.equal(r.rate, 0.0833);
  assert.equal(r.total, 4331.6);
  assert.equal(r.shares[0].amount, 4331.6);
});

test('custom rate overrides the default', () => {
  const r = calculateCommission({ price: 500000, type: 'sale', rate: 0.03, agents: { listing: 'a1' } });
  assert.equal(r.total, 15000);
});

test('rejects bad input', () => {
  assert.throws(() => calculateCommission({ price: -1, type: 'sale', agents: A }), RangeError);
  assert.throws(() => calculateCommission({ price: 10, type: 'auction', agents: A }), RangeError);
  assert.throws(() => calculateCommission({ price: 10, type: 'sale', rate: 0, agents: A }), RangeError);
  assert.throws(() => calculateCommission({ price: 10, type: 'sale', agents: {} }), RangeError);
});
