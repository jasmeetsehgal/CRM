'use strict';

/**
 * Seeds the database with sample agents and ~100 Sydney properties.
 * Usage: node scripts/seed.js [count]
 * Clears the agents, properties, leads, deals and buyers collections first.
 * Prints each agent's API key once. Keep them safe, they are not stored in plain text.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const config = require('../src/config');
const { Agent, Property, Lead, Deal, Buyer } = require('../src/models');
const { SUBURBS, STREETS, STREET_TYPES, FEATURES } = require('./data/sydney');
const { buildProperties, AGENTS } = require('./data/generate');
const { buildBuyers } = require('./data/buyers');

async function main() {
  const count = Number(process.argv[2]) || 100;
  await mongoose.connect(config.mongoUri);
  await Promise.all([
    Agent.deleteMany({}), Property.deleteMany({}), Lead.deleteMany({}), Deal.deleteMany({}), Buyer.deleteMany({}),
  ]);

  const keys = [];
  const agents = [];
  for (const a of AGENTS) {
    const apiKey = crypto.randomBytes(32).toString('hex');
    agents.push(await Agent.create({ ...a, apiKeyHash: Agent.hashKey(apiKey) }));
    keys.push({ name: a.name, email: a.email, apiKey });
  }

  const docs = buildProperties({ count, agents, suburbs: SUBURBS, streets: STREETS, streetTypes: STREET_TYPES, features: FEATURES });
  await Property.insertMany(docs);
  const buyers = buildBuyers(agents);
  await Buyer.insertMany(buyers);

  console.log(`Seeded ${agents.length} agents, ${docs.length} properties and ${buyers.length} buyers.`);
  console.log('Agent API keys (save these now, they will not be shown again):');
  for (const k of keys) console.log(`  ${k.name} <${k.email}>  ${k.apiKey}`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

module.exports = { main };
