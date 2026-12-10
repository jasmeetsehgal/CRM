'use strict';

/**
 * Rule-based lead scoring (blueprint 5.4). Each rule adds its weight when it passes. The total is capped at 100.
 * Rules are evaluated against a flat context built from the lead and its listing (see leadContext).
 */

const OPS = ['not_empty', 'empty', 'equals', 'contains', 'gte', 'lte', 'in'];

const DEFAULT_RULES = [
  { field: 'phone', op: 'not_empty', weight: 15, label: 'Gave a phone number' },
  { field: 'hasProperty', op: 'equals', value: true, weight: 20, label: 'Enquired about a listing' },
  { field: 'intent', op: 'in', value: ['buy', 'rent'], weight: 25, label: 'Wants to buy or rent' },
  { field: 'intent', op: 'equals', value: 'appraisal', weight: 20, label: 'Wants an appraisal' },
  { field: 'message', op: 'contains', value: ['inspect', 'viewing', 'visit'], weight: 15, label: 'Wants to see the property' },
  { field: 'message', op: 'contains', value: ['finance', 'pre-approved', 'pre approved', 'cash'], weight: 15, label: 'Mentions finance' },
  { field: 'propertyPrice', op: 'gte', value: 1000000, weight: 10, label: 'Listing over $1m' },
];

const toArray = (v) => (Array.isArray(v) ? v : [v]);

function evaluateRule(rule, ctx) {
  const actual = ctx[rule.field];
  const isEmpty = actual === undefined || actual === null || actual === '';
  switch (rule.op) {
    case 'not_empty': return !isEmpty;
    case 'empty': return isEmpty;
    case 'equals': return actual === rule.value;
    case 'contains': {
      const haystack = String(actual || '').toLowerCase();
      return toArray(rule.value).some((needle) => haystack.includes(String(needle).toLowerCase()));
    }
    case 'gte': return typeof actual === 'number' && actual >= rule.value;
    case 'lte': return typeof actual === 'number' && actual <= rule.value;
    case 'in': return toArray(rule.value).includes(actual);
    default: return false;
  }
}

function bandFor(score) {
  if (score >= 70) return 'hot';
  if (score >= 40) return 'warm';
  return 'cold';
}

/** @returns {{ score: number, band: string, reasons: string[] }} */
function scoreLead(rules, ctx) {
  const reasons = [];
  let total = 0;
  for (const rule of rules) {
    if (evaluateRule(rule, ctx)) {
      total += rule.weight;
      reasons.push(rule.label || `${rule.field} ${rule.op}`);
    }
  }
  const score = Math.max(0, Math.min(100, total));
  return { score, band: bandFor(score), reasons };
}

/** Flat context the rules read from. `property` is the listing the enquiry is about, if any. */
function leadContext(lead, property) {
  return {
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
    intent: lead.intent,
    message: lead.message,
    source: lead.source,
    hasProperty: Boolean(property),
    propertyPrice: property ? property.price : undefined,
    propertyType: property ? property.propertyType : undefined,
    suburb: property ? property.suburb : undefined,
  };
}

module.exports = { DEFAULT_RULES, OPS, evaluateRule, scoreLead, bandFor, leadContext };
