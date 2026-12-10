'use strict';

/**
 * Buyer <-> property matching. Scores a buyer's requirements against a listing on a 0-100 scale.
 *
 * Points (blueprint section 5.3):
 *   Budget        0-40  exact range +40, within 15% of the range +28, within 30% +12, no budget set +15
 *   Suburb        0-30  listing suburb is one of the buyer's suburbs +30, no suburb preference +15
 *   Bedrooms      0-15  listing has at least the required bedrooms +15, one short +5
 *   Property type 0-15  listing type is wanted +15, no preference +15
 *   Readiness     +5    buyer is pre-approved or a cash buyer (bonus, total capped at 100)
 *
 * A buyer only matches a listing of the same kind: an 'buy' buyer sees sales, a 'rent' buyer sees leases.
 */

const MIN_SCORE_DEFAULT = 25;
const READY_FINANCE = ['pre_approved', 'cash'];
const INTENT_TO_LISTING = { buy: 'sale', rent: 'lease' };
const ACTIVE_STATUSES = ['active', 'under_offer'];

const norm = (s) => String(s || '').trim().toLowerCase();

function budgetScore(buyer, price) {
  const hasMin = typeof buyer.minPrice === 'number';
  const hasMax = typeof buyer.maxPrice === 'number';
  if (!hasMin && !hasMax) return { points: 15, reason: 'Open budget' };

  const lo = hasMin ? buyer.minPrice : 0;
  const hi = hasMax ? buyer.maxPrice : Infinity;
  if (price >= lo && price <= hi) return { points: 40, reason: 'Price within budget' };

  const gap = price < lo ? (lo - price) / lo : (price - hi) / hi;
  if (gap <= 0.15) return { points: 28, reason: 'Price within 15% of budget' };
  if (gap <= 0.3) return { points: 12, reason: 'Price within 30% of budget' };
  return { points: 0, reason: null };
}

function suburbScore(buyer, suburb) {
  const wanted = (buyer.suburbs || []).map(norm).filter(Boolean);
  if (wanted.length === 0) return { points: 15, reason: null };
  if (wanted.includes(norm(suburb))) return { points: 30, reason: 'Wanted suburb' };
  return { points: 0, reason: null };
}

function bedroomScore(buyer, bedrooms) {
  const need = buyer.minBedrooms || 0;
  if (need === 0 || bedrooms >= need) return { points: 15, reason: need ? `${need}+ bedrooms` : null };
  if (bedrooms === need - 1) return { points: 5, reason: 'One bedroom short' };
  return { points: 0, reason: null };
}

function typeScore(buyer, propertyType) {
  const wanted = buyer.propertyTypes || [];
  if (wanted.length === 0) return { points: 15, reason: null };
  if (wanted.includes(propertyType)) return { points: 15, reason: 'Wanted property type' };
  return { points: 0, reason: null };
}

/**
 * @returns {{ score: number, reasons: string[] } | null} null when the listing is the wrong kind for this buyer.
 */
function scorePair(buyer, property) {
  if (INTENT_TO_LISTING[buyer.intent] !== property.listingType) return null;

  const parts = [
    budgetScore(buyer, property.price),
    suburbScore(buyer, property.suburb),
    bedroomScore(buyer, property.bedrooms || 0),
    typeScore(buyer, property.propertyType),
  ];
  let score = parts.reduce((sum, p) => sum + p.points, 0);
  const reasons = parts.map((p) => p.reason).filter(Boolean);

  if (READY_FINANCE.includes(buyer.financeStatus)) {
    score += 5;
    reasons.push(buyer.financeStatus === 'cash' ? 'Cash buyer' : 'Pre-approved');
  }
  return { score: Math.min(score, 100), reasons };
}

/** Scores many listings for one buyer, keeps those at or above minScore, best first. */
function matchPropertiesForBuyer(buyer, properties, minScore = MIN_SCORE_DEFAULT) {
  return properties
    .filter((p) => ACTIVE_STATUSES.includes(p.status))
    .map((p) => ({ property: p, ...(scorePair(buyer, p) || { score: -1, reasons: [] }) }))
    .filter((m) => m.score >= minScore)
    .sort((a, b) => b.score - a.score);
}

/** Scores many buyers for one listing, keeps those at or above minScore, best first. */
function matchBuyersForProperty(property, buyers, minScore = MIN_SCORE_DEFAULT) {
  if (!ACTIVE_STATUSES.includes(property.status)) return [];
  return buyers
    .map((b) => ({ buyer: b, ...(scorePair(b, property) || { score: -1, reasons: [] }) }))
    .filter((m) => m.score >= minScore)
    .sort((a, b) => b.score - a.score);
}

module.exports = {
  scorePair,
  matchPropertiesForBuyer,
  matchBuyersForProperty,
  MIN_SCORE_DEFAULT,
  INTENT_TO_LISTING,
};
