'use strict';

/**
 * Auto-assignment (blueprint 5.4). Pure functions. The route handles storage and load counts.
 *
 * A rule has: strategy ('fixed' | 'round_robin' | 'least_loaded'), pool (agent ids) or fixedAgent,
 * priority (lower runs first), optional minScore (the rule only applies to leads at or above it), active.
 */

const STRATEGIES = ['fixed', 'round_robin', 'least_loaded'];

/** Returns the first active rule, by priority, that applies to a lead with this score. */
function selectRule(rules, leadScore) {
  return [...rules]
    .filter((r) => r.active !== false)
    .filter((r) => r.minScore === undefined || r.minScore === null || leadScore >= r.minScore)
    .sort((a, b) => a.priority - b.priority)[0] || null;
}

/**
 * @param {object} rule
 * @param {object} state
 * @param {number} [state.cursor]  Index of the last round-robin pick, before this one.
 * @param {Object<string, number>} [state.loads]  Open lead count per agent id, for least_loaded.
 * @returns {string|null} agent id, or null when the rule cannot pick anyone.
 */
function pickAgent(rule, { cursor = 0, loads = {} } = {}) {
  if (!rule) return null;
  const pool = (rule.pool || []).map(String);
  if (rule.strategy === 'fixed') return rule.fixedAgent ? String(rule.fixedAgent) : null;
  if (pool.length === 0) return null;
  if (rule.strategy === 'round_robin') return pool[((cursor % pool.length) + pool.length) % pool.length];
  if (rule.strategy === 'least_loaded') {
    return pool.reduce((best, id) => ((loads[id] || 0) < (loads[best] || 0) ? id : best), pool[0]);
  }
  return null;
}

module.exports = { selectRule, pickAgent, STRATEGIES };
