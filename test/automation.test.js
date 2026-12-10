'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_RULES, scoreLead, bandFor, evaluateRule, leadContext } = require('../src/services/lead-score');
const { selectRule, pickAgent } = require('../src/services/assignment');
const { validateScoringRule, validateAssignmentRule } = require('../src/services/validate');

const A = '64b0000000000000000000aa';
const B = '64b0000000000000000000bb';
const C = '64b0000000000000000000cc';

test('each operator behaves as documented', () => {
  assert.equal(evaluateRule({ field: 'x', op: 'not_empty' }, { x: 'a' }), true);
  assert.equal(evaluateRule({ field: 'x', op: 'not_empty' }, { x: '' }), false);
  assert.equal(evaluateRule({ field: 'x', op: 'empty' }, {}), true);
  assert.equal(evaluateRule({ field: 'x', op: 'equals', value: 3 }, { x: 3 }), true);
  assert.equal(evaluateRule({ field: 'x', op: 'contains', value: ['Inspect'] }, { x: 'Can we INSPECT?' }), true);
  assert.equal(evaluateRule({ field: 'x', op: 'gte', value: 10 }, { x: 10 }), true);
  assert.equal(evaluateRule({ field: 'x', op: 'gte', value: 10 }, { x: '20' }), false);
  assert.equal(evaluateRule({ field: 'x', op: 'lte', value: 5 }, { x: 4 }), true);
  assert.equal(evaluateRule({ field: 'x', op: 'in', value: ['a', 'b'] }, { x: 'b' }), true);
  assert.equal(evaluateRule({ field: 'x', op: 'unknown' }, { x: 1 }), false);
});

test('bands: hot from 70, warm from 40, cold below', () => {
  assert.equal(bandFor(70), 'hot');
  assert.equal(bandFor(69), 'warm');
  assert.equal(bandFor(40), 'warm');
  assert.equal(bandFor(39), 'cold');
});

test('default rules score a strong enquiry as hot and a bare one as cold', () => {
  const strong = scoreLead(DEFAULT_RULES, {
    phone: '0400 000 000', hasProperty: true, intent: 'buy', message: 'Can we book an inspection? Pre-approved.', propertyPrice: 1500000,
  });
  assert.equal(strong.score, 100);
  assert.equal(strong.band, 'hot');
  assert.ok(strong.reasons.includes('Wants to see the property'));

  const bare = scoreLead(DEFAULT_RULES, { intent: 'general', message: 'hi', hasProperty: false });
  assert.equal(bare.score, 0);
  assert.equal(bare.band, 'cold');
});

test('score is capped at 100 and sums rule weights', () => {
  const rules = [{ field: 'a', op: 'not_empty', weight: 70 }, { field: 'b', op: 'not_empty', weight: 60 }];
  assert.equal(scoreLead(rules, { a: 1, b: 1 }).score, 100);
  assert.equal(scoreLead(rules, { a: 1 }).score, 70);
});

test('leadContext reads the listing when there is one', () => {
  const ctx = leadContext({ name: 'Sam', email: 'sam@example.com', intent: 'buy', message: 'hi' }, { price: 900, propertyType: 'house', suburb: 'Bondi' });
  assert.equal(ctx.hasProperty, true);
  assert.equal(ctx.propertyPrice, 900);
  assert.equal(leadContext({ intent: 'buy' }, null).hasProperty, false);
});

test('selectRule takes the lowest priority active rule that meets minScore', () => {
  const rules = [
    { _id: 'low', priority: 5, strategy: 'fixed', active: true, minScore: 70 },
    { _id: 'any', priority: 10, strategy: 'round_robin', active: true },
    { _id: 'off', priority: 1, strategy: 'fixed', active: false },
  ];
  assert.equal(selectRule(rules, 80)._id, 'low');
  assert.equal(selectRule(rules, 20)._id, 'any');
  assert.equal(selectRule([], 50), null);
});

test('round robin cycles the pool and wraps around', () => {
  const rule = { strategy: 'round_robin', pool: [A, B, C] };
  assert.equal(pickAgent(rule, { cursor: 0 }), A);
  assert.equal(pickAgent(rule, { cursor: 1 }), B);
  assert.equal(pickAgent(rule, { cursor: 3 }), A);
});

test('least loaded picks the agent with fewest open leads, ties go to pool order', () => {
  const rule = { strategy: 'least_loaded', pool: [A, B, C] };
  assert.equal(pickAgent(rule, { loads: { [A]: 4, [B]: 1, [C]: 2 } }), B);
  assert.equal(pickAgent(rule, { loads: {} }), A);
});

test('fixed rule picks its agent, and an empty pool picks nobody', () => {
  assert.equal(pickAgent({ strategy: 'fixed', fixedAgent: C }, {}), C);
  assert.equal(pickAgent({ strategy: 'round_robin', pool: [] }, { cursor: 0 }), null);
  assert.equal(pickAgent(null, {}), null);
});

test('scoring rule validation checks operator, weight and value', () => {
  assert.deepEqual(validateScoringRule({ field: 'phone', op: 'not_empty', weight: 10 }), {});
  const bad = validateScoringRule({ field: '', op: 'regex', weight: 500 });
  assert.ok(bad.field && bad.op && bad.weight);
  assert.ok(validateScoringRule({ field: 'intent', op: 'equals', weight: 5 }).value);
});

test('assignment rule validation checks strategy and agent ids', () => {
  assert.deepEqual(validateAssignmentRule({ name: 'RR', strategy: 'round_robin', pool: [A, B], priority: 1 }), {});
  assert.ok(validateAssignmentRule({ name: 'x', strategy: 'fixed', priority: 1 }).fixedAgentId);
  assert.ok(validateAssignmentRule({ name: 'x', strategy: 'round_robin', pool: ['nope'], priority: 1 }).pool);
  assert.ok(validateAssignmentRule({ name: 'x', strategy: 'random', pool: [A], priority: 1 }).strategy);
});
