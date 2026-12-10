'use strict';

const express = require('express');
const { Agent, Session } = require('../models');
const { requireAdmin, requireAgent } = require('../middleware/auth');
const { validateLogin, validateUserUpdate, assertValid } = require('../services/validate');
const { hashPassword, verifyPassword, newSessionToken } = require('../services/password');
const { recordAudit } = require('../services/audit');
const { isObjectId, notFound } = require('./helpers');

const router = express.Router();
const SESSION_DAYS = 7;

// Sign in with email and password. Returns a session token for the Authorization header.
router.post('/login', async (req, res, next) => {
  try {
    const body = req.body || {};
    assertValid(validateLogin(body));
    const agent = await Agent.findOne({ email: body.email.toLowerCase().trim() }).select('+passwordHash');
    if (!agent || !verifyPassword(body.password, agent.passwordHash)) {
      await recordAudit({ action: 'login.failed', entityType: 'Agent', detail: { email: body.email.toLowerCase().trim() } });
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    const token = newSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 3600e3);
    await Session.create({ tokenHash: Agent.hashKey(token), agent: agent._id, expiresAt });
    await recordAudit({ actorId: agent._id, action: 'login', entityType: 'Agent', entityId: agent._id });
    return res.json({
      token,
      expiresAt,
      agent: { id: agent.id, name: agent.name, email: agent.email, role: agent.role },
    });
  } catch (err) {
    return next(err);
  }
});

// Sign out. Ends the session behind this token. API keys are not affected.
router.post('/logout', requireAgent, async (req, res, next) => {
  try {
    if (req.sessionToken) {
      await Session.deleteOne({ tokenHash: Agent.hashKey(req.sessionToken) });
      await recordAudit({ actorId: req.agent._id, action: 'logout', entityType: 'Agent', entityId: req.agent._id });
    }
    return res.status(204).end();
  } catch (err) {
    return next(err);
  }
});

// Admin sets an agent's role or password. Setting a password does not end existing sessions.
router.patch('/users/:id', requireAdmin, async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'User not found');
    const body = req.body || {};
    assertValid(validateUserUpdate(body));
    const agent = await Agent.findById(req.params.id).select('+passwordHash');
    if (!agent) return notFound(res, 'User not found');
    if (body.role !== undefined) agent.role = body.role;
    if (body.password !== undefined) agent.passwordHash = hashPassword(body.password);
    await agent.save();
    await recordAudit({
      action: 'user.update', entityType: 'Agent', entityId: agent._id,
      detail: { role: body.role, passwordChanged: body.password !== undefined },
    });
    return res.json({ id: agent.id, name: agent.name, email: agent.email, role: agent.role });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
