'use strict';

/** Database side of scoring and auto-assignment. The rules themselves are pure (lead-score.js, assignment.js). */

const { AssignmentCursor, AssignmentRule, Lead, ScoringRule } = require('../models');
const { DEFAULT_RULES } = require('./lead-score');
const { selectRule, pickAgent } = require('./assignment');

const OPEN_STATUSES = ['new', 'contacted', 'qualified'];

/** Active scoring rules from the database, or the built-in defaults when none are saved. */
async function loadScoringRules() {
  const stored = await ScoringRule.find({ active: true }).sort({ _id: 1 }).lean();
  return stored.length ? stored : DEFAULT_RULES;
}

async function openLeadLoads(pool) {
  const rows = await Lead.aggregate([
    { $match: { assignedAgent: { $in: pool }, status: { $in: OPEN_STATUSES } } },
    { $group: { _id: '$assignedAgent', n: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((r) => [String(r._id), r.n]));
}

/**
 * Picks the agent for a new lead. Falls back to the listing agent, then to nobody.
 * @param {number} score   Lead score from scoreLead.
 * @param {object|null} property  The listing the enquiry is about.
 * @returns {Promise<string|null>} agent id
 */
async function assignLead(score, property) {
  const rules = await AssignmentRule.find({ active: true }).lean();
  const rule = selectRule(rules, score);
  if (rule) {
    const state = {};
    if (rule.strategy === 'round_robin') {
      const cursor = await AssignmentCursor.findByIdAndUpdate(
        String(rule._id), { $inc: { index: 1 } }, { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      state.cursor = cursor.index - 1;
    } else if (rule.strategy === 'least_loaded') {
      state.loads = await openLeadLoads((rule.pool || []).map(String));
    }
    const picked = pickAgent(rule, state);
    if (picked) return picked;
  }
  return property ? String(property.listingAgent) : null;
}

module.exports = { loadScoringRules, assignLead, openLeadLoads };
