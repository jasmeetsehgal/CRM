'use strict';

const crypto = require('crypto');
const config = require('../config');
const { Agent } = require('../models');

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/** Requires `X-Admin-Token` matching ADMIN_TOKEN. Used for creating agents. */
function requireAdmin(req, res, next) {
  if (!config.adminToken) return res.status(503).json({ error: 'ADMIN_TOKEN is not configured' });
  if (!safeEqual(req.get('x-admin-token') || '', config.adminToken)) {
    return res.status(401).json({ error: 'Invalid admin token' });
  }
  return next();
}

/** Requires `Authorization: Bearer <agent api key>`. Sets req.agent. */
async function requireAgent(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) return res.status(401).json({ error: 'Missing bearer token' });
    const agent = await Agent.findOne({ apiKeyHash: Agent.hashKey(match[1]) });
    if (!agent) return res.status(401).json({ error: 'Invalid API key' });
    req.agent = agent;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { requireAdmin, requireAgent, safeEqual };
