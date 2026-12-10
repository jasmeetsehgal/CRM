'use strict';

const config = require('../config');

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Calculate how an agency commission is divided between agents.
 *
 * @param {object} params
 * @param {number} params.price            Sale price, or annual rent for leases. Must be >= 0.
 * @param {string} params.type             'sale' or 'lease'.
 * @param {number} [params.rate]           Commission rate as a fraction, e.g. 0.025 for 2.5%.
 * @param {object} params.agents           Map of role -> agentId. Roles: listing, selling, manager.
 * @param {object} [params.split]          Weight per role (default config.commissionSplit).
 * @returns {{ total: number, rate: number, shares: Array<{role, agentId, weight, amount}> }}
 */
function calculateCommission({ price, type, rate, agents, split = config.commissionSplit }) {
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
    throw new RangeError('price must be a non-negative number');
  }
  if (type !== 'sale' && type !== 'lease') {
    throw new RangeError("type must be 'sale' or 'lease'");
  }
  const effectiveRate =
    rate !== undefined && rate !== null
      ? rate
      : type === 'sale'
        ? config.defaultSaleCommissionRate
        : config.defaultLeaseCommissionRate;
  if (!(effectiveRate > 0 && effectiveRate <= 1)) {
    throw new RangeError('rate must be greater than 0 and at most 1');
  }

  const present = Object.keys(agents || {}).filter((role) => agents[role] && split[role] > 0);
  if (present.length === 0) {
    throw new RangeError('at least one agent role is required');
  }
  const weightSum = present.reduce((sum, role) => sum + split[role], 0);

  const total = round2(price * effectiveRate);
  let allocated = 0;
  const shares = present.map((role, index) => {
    const weight = split[role];
    // Give the rounding remainder to the last share so the shares always sum to total.
    const amount =
      index === present.length - 1 ? round2(total - allocated) : round2((total * weight) / weightSum);
    allocated = round2(allocated + amount);
    return { role, agentId: String(agents[role]), weight: weight / weightSum, amount };
  });

  return { total, rate: effectiveRate, shares };
}

module.exports = { calculateCommission, round2 };
