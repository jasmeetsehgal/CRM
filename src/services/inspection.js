'use strict';

/**
 * Open for inspection (OFI) helpers. Pure functions so they can be unit tested without a database.
 */

const LISTING_TO_INTENT = { sale: 'buy', lease: 'rent' };

/** Returns the inspection whose time window contains `now`. The latest start wins if windows overlap. */
function findOpenInspection(inspections, now = new Date()) {
  const t = now.getTime();
  return inspections
    .filter((i) => new Date(i.startsAt).getTime() <= t && t <= new Date(i.endsAt).getTime())
    .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt))[0] || null;
}

/** Defaults for the buyer record created when someone checks in at an inspection. */
function buyerDefaultsForListing(property) {
  return {
    intent: LISTING_TO_INTENT[property.listingType] || 'buy',
    suburbs: property.suburb ? [property.suburb] : [],
    propertyTypes: property.propertyType ? [property.propertyType] : [],
  };
}

module.exports = { findOpenInspection, buyerDefaultsForListing, LISTING_TO_INTENT };
