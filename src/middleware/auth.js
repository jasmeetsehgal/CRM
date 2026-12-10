'use strict';

const crypto = require('crypto');
const config = require('../config');
const { Agent, Session } = require('../models');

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
    const token = match[1];
    const session = await Session.findOne({ tokenHash: Agent.hashKey(token), expiresAt: { $gt: new Date() } }).lean();
    const agent = session
      ? await Agent.findById(session.agent)
      : await Agent.findOne({ apiKeyHash: Agent.hashKey(token) });
    if (!agent) return res.status(401).json({ error: 'Invalid API key or session' });
    if (agent.role === 'viewer' && !['GET', 'HEAD'].includes(req.method)) {
      return res.status(403).json({ error: 'Viewers have read-only access' });
    }
    req.agent = agent;
    req.sessionToken = session ? token : null;
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Requires the agent to have the principal role (agency owner). Use after requireAgent. */
function requirePrincipal(req, res, next) {
  if (!req.agent || req.agent.role !== 'principal') return res.status(403).json({ error: 'Principal access required' });
  return next();
}

module.exports = { requireAdmin, requireAgent, requirePrincipal, safeEqual };
