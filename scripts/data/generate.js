'use strict';

// Deterministic generator so every seed run produces the same data set.
const AGENTS = [
  { name: 'Olivia Chen', email: 'olivia.chen@example.com', phone: '+61 2 9000 1001', agency: 'Harbour Realty' },
  { name: 'Liam Nguyen', email: 'liam.nguyen@example.com', phone: '+61 2 9000 1002', agency: 'Harbour Realty' },
  { name: 'Ava Thompson', email: 'ava.thompson@example.com', phone: '+61 2 9000 1003', agency: 'Eastern Suburbs Property' },
  { name: 'Noah Patel', email: 'noah.patel@example.com', phone: '+61 2 9000 1004', agency: 'Western Sydney Estates' },
];

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildProperties({ count, agents, suburbs, streetsBySuburb, features }) {
  const rand = rng(20261210);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const between = (min, max) => Math.round(min + rand() * (max - min));
  const docs = [];
  const used = new Set();

  while (docs.length < count) {
    const suburb = pick(suburbs);
    const number = between(1, 240);
    const street = pick(streetsBySuburb[suburb.name]); // a street that is in this suburb
    const address = `${number} ${street}`;
    const key = `${address}|${suburb.name}`;
    if (used.has(key)) continue;
    used.add(key);

    const listingType = rand() < 0.7 ? 'sale' : 'lease';
    const propertyType = pick(['house', 'apartment', 'apartment', 'townhouse', 'terrace', 'villa', 'studio']);
    const bedrooms = propertyType === 'studio' ? 0 : between(1, 5);
    const bathrooms = Math.max(1, Math.min(bedrooms, between(1, 3)));
    const parking = between(0, 2);
    const landArea = propertyType === 'house' || propertyType === 'villa' ? between(250, 900) : undefined;
    const floorArea = between(40, 320);
    // Suburb-based price bands, roughly reflecting the area. Illustrative only.
    const premium = { 'Mosman': 2.2, 'Bondi': 1.8, 'Manly': 1.7, 'Balmain': 1.7, 'Surry Hills': 1.5, 'Lane Cove': 1.5, 'Coogee': 1.6, 'Pyrmont': 1.5, 'Rozelle': 1.5 }[suburb.name] || 1.0;
    const sale = Math.round((900000 + bedrooms * 180000 + rand() * 400000) * premium / 1000) * 1000;
    const weekly = Math.round((450 + bedrooms * 120 + rand() * 200) * premium / 5) * 5;

    const picked = [...features].sort(() => rand() - 0.5).slice(0, between(2, 5));
    const listingAgent = agents[docs.length % agents.length];
    const managingAgent = rand() < 0.3 ? agents[(docs.length + 1) % agents.length] : undefined;
    const sharedWith = rand() < 0.4 ? [agents[(docs.length + 2) % agents.length]._id] : [];
    const statusRoll = rand();
    const status = statusRoll < 0.8 ? 'active' : statusRoll < 0.9 ? 'under_offer' : 'withdrawn';

    docs.push({
      address,
      suburb: suburb.name,
      state: 'NSW',
      postcode: suburb.postcode,
      location: {
        type: 'Point',
        coordinates: [Number((suburb.lng + (rand() - 0.5) * 0.02).toFixed(6)), Number((suburb.lat + (rand() - 0.5) * 0.015).toFixed(6))],
      },
      listingType,
      propertyType,
      status,
      price: listingType === 'sale' ? sale : weekly * 52,
      bedrooms,
      bathrooms,
      parking,
      landArea,
      floorArea,
      description: `${bedrooms}-bedroom ${propertyType} in ${suburb.name}, ${picked.slice(0, 2).join(' and ').toLowerCase()}. Close to local shops and transport.`,
      features: picked,
      isPublic: status !== 'withdrawn',
      listingAgent: listingAgent._id,
      managingAgent: managingAgent ? managingAgent._id : undefined,
      sharedWith,
    });
  }
  return docs;
}

module.exports = { buildProperties, AGENTS, rng };
