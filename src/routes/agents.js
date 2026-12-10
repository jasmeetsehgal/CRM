'use strict';

const crypto = require('crypto');
const express = require('express');
const { Agent, Deal } = require('../models');
const { requireAdmin, requireAgent } = require('../middleware/auth');
const { assertValid, EMAIL } = require('../services/validate');
const { isObjectId, notFound, forbidden } = require('./helpers');

const router = express.Router();

// Admin creates an agent. The API key is shown only once.
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const { name, email, phone, agency } = req.body || {};
    const errors = {};
    if (!name || !String(name).trim()) errors.name = 'name is required';
    if (!email || !EMAIL.test(email)) errors.email = 'a valid email is required';
    assertValid(errors);

    const apiKey = crypto.randomBytes(32).toString('hex');
    const agent = await Agent.create({
      name, email, phone, agency, apiKeyHash: Agent.hashKey(apiKey),
    });
    return res.status(201).json({
      id: agent.id, name: agent.name, email: agent.email, phone: agent.phone, agency: agent.agency, apiKey,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/', requireAgent, async (_req, res, next) => {
  try {
    const agents = await Agent.find({}, 'name email phone agency').sort({ name: 1 }).lean();
    return res.json({ data: agents.map((a) => ({ id: a._id, name: a.name, email: a.email, phone: a.phone, agency: a.agency })) });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAgent, (req, res) => {
  const a = req.agent;
  return res.json({ id: a.id, name: a.name, email: a.email, phone: a.phone, agency: a.agency });
});

// Commission summary for one agent. An agent may only see their own.
router.get('/:id/commissions', requireAgent, async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Agent not found');
    if (String(req.agent._id) !== req.params.id) return forbidden(res, 'You can only view your own commissions');

    const match = { 'shares.agent': req.agent._id };
    if (req.query.from || req.query.to) {
      match.closedAt = {};
      if (req.query.from) match.closedAt.$gte = new Date(req.query.from);
      if (req.query.to) match.closedAt.$lte = new Date(req.query.to);
    }
    const deals = await Deal.find(match).sort({ closedAt: -1 }).populate('property', 'address suburb').lean();

    const byRole = { listing: 0, selling: 0, manager: 0 };
    let total = 0;
    const items = deals.map((d) => {
      const mine = d.shares.filter((s) => String(s.agent) === String(req.agent._id));
      const amount = Math.round(mine.reduce((sum, s) => sum + s.amount, 0) * 100) / 100;
      mine.forEach((s) => { byRole[s.role] = Math.round((byRole[s.role] + s.amount) * 100) / 100; });
      total = Math.round((total + amount) * 100) / 100;
      return {
        dealId: d._id,
        property: d.property ? { id: d.property._id, address: d.property.address, suburb: d.property.suburb } : null,
        type: d.type,
        price: d.price,
        rate: d.rate,
        roles: mine.map((s) => s.role),
        amount,
        closedAt: d.closedAt,
      };
    });
    return res.json({ agentId: req.agent.id, total, byRole, deals: items });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
