'use strict';

// Illustrative buyer and renter profiles, spread across the seeded agents.
const BUYERS = [
  { name: 'Priya Nair', intent: 'buy', minPrice: 900000, maxPrice: 1300000, minBedrooms: 2, suburbs: ['Surry Hills', 'Newtown', 'Marrickville'], propertyTypes: ['apartment', 'townhouse'], financeStatus: 'pre_approved' },
  { name: 'Tom Harris', intent: 'buy', minPrice: 1500000, maxPrice: 2200000, minBedrooms: 3, suburbs: ['Mosman', 'Manly', 'Balmain'], propertyTypes: ['house', 'terrace'], financeStatus: 'cash' },
  { name: 'Wei Zhang', intent: 'buy', maxPrice: 1100000, minBedrooms: 1, suburbs: ['Chatswood', 'Ryde', 'Strathfield'], propertyTypes: ['apartment'], financeStatus: 'subject_to_finance' },
  { name: 'Emma Clarke', intent: 'rent', minPrice: 600, maxPrice: 900, minBedrooms: 2, suburbs: ['Bondi', 'Coogee', 'Randwick'], propertyTypes: ['apartment', 'studio'], financeStatus: 'none' },
  { name: 'Liam O’Brien', intent: 'buy', minPrice: 700000, maxPrice: 1000000, minBedrooms: 2, suburbs: ['Parramatta', 'Strathfield'], propertyTypes: [], financeStatus: 'pre_approved' },
  { name: 'Aisha Khan', intent: 'rent', minPrice: 700, maxPrice: 1100, minBedrooms: 3, suburbs: ['Chatswood', 'Mosman'], propertyTypes: ['house', 'townhouse'], financeStatus: 'none' },
  { name: 'Noah Smith', intent: 'buy', minPrice: 1000000, maxPrice: 1600000, minBedrooms: 3, suburbs: ['Pyrmont', 'Balmain', 'Newtown'], propertyTypes: ['townhouse', 'house'], financeStatus: 'pre_approved' },
  { name: 'Grace Lim', intent: 'rent', maxPrice: 800, minBedrooms: 1, suburbs: ['Pyrmont', 'Surry Hills'], propertyTypes: ['apartment'], financeStatus: 'none' },
];

/** Gives each buyer an owner in rotation. Returns plain objects ready for Buyer.insertMany. */
function buildBuyers(agents) {
  return BUYERS.map((b, i) => ({
    ...b,
    email: `${b.name.toLowerCase().normalize('NFD').replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@example.com`,
    owner: agents[i % agents.length]._id,
  }));
}

module.exports = { BUYERS, buildBuyers };
