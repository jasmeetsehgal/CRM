'use strict';

const { recordAudit } = require('../services/audit');
const express = require('express');
const { Agent, Buyer, Property } = require('../models');
const { requireAgent } = require('../middleware/auth');
const { validateBuyer, assertValid } = require('../services/validate');
const { canAccess } = require('../services/access');
const { matchPropertiesForBuyer, MIN_SCORE_DEFAULT, INTENT_TO_LISTING } = require('../services/match');
const { parsePaging, isObjectId, notFound, forbidden } = require('./helpers');

const router = express.Router();
router.use(requireAgent);

const canSeeBuyer = (buyer, agentId) =>
  String(buyer.owner) === String(agentId) || (buyer.assignedAgent && String(buyer.assignedAgent) === String(agentId));

const BUYER_FIELDS = ['name', 'email', 'phone', 'intent', 'minPrice', 'maxPrice', 'minBedrooms', 'suburbs',
  'propertyTypes', 'financeStatus', 'notes'];

// Buyers the agent owns or is assigned.
router.get('/', async (req, res, next) => {
  try {
    const me = req.agent._id;
    const filter = { $or: [{ owner: me }, { assignedAgent: me }] };
    const { limit, skip, page } = parsePaging(req.query);
    const [items, total] = await Promise.all([
      Buyer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Buyer.countDocuments(filter),
    ]);
    return res.json({ data: items, page, limit, total });
  } catch (err) {
    return next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const body = req.body || {};
    assertValid(validateBuyer(body));
    const data = {};
    for (const key of BUYER_FIELDS) if (body[key] !== undefined) data[key] = body[key];
    const buyer = await Buyer.create({ ...data, owner: req.agent._id });
    await recordAudit({ actorId: req.agent._id, action: 'buyer.create', entityType: 'Buyer', entityId: buyer._id });
    return res.status(201).json(buyer);
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Buyer not found');
    const buyer = await Buyer.findById(req.params.id);
    if (!buyer) return notFound(res, 'Buyer not found');
    if (!canSeeBuyer(buyer, req.agent._id)) return forbidden(res);
    return res.json(buyer);
  } catch (err) {
    return next(err);
  }
});

// Only the owning agent edits a buyer, or reassigns them to another agent.
router.patch('/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Buyer not found');
    const buyer = await Buyer.findById(req.params.id);
    if (!buyer) return notFound(res, 'Buyer not found');
    if (String(buyer.owner) !== String(req.agent._id)) return forbidden(res, 'Only the owning agent can edit this buyer');

    const body = req.body || {};
    assertValid(validateBuyer(body, { partial: true }));
    for (const key of BUYER_FIELDS) if (body[key] !== undefined) buyer[key] = body[key];

    if (body.assignedAgentId !== undefined) {
      if (body.assignedAgentId === null) {
        buyer.assignedAgent = undefined;
      } else {
        if (!isObjectId(body.assignedAgentId)) return res.status(400).json({ error: 'assignedAgentId must be an agent id' });
        if (!(await Agent.exists({ _id: body.assignedAgentId }))) {
          return res.status(400).json({ error: 'assignedAgentId does not match an agent' });
        }
        buyer.assignedAgent = body.assignedAgentId;
      }
    }
    await buyer.save();
    await recordAudit({ actorId: req.agent._id, action: 'buyer.update', entityType: 'Buyer', entityId: buyer._id, detail: { fields: Object.keys(body) } });
    return res.json(buyer);
  } catch (err) {
    return next(err);
  }
});

// Properties that suit this buyer, from listings the agent can access.
router.get('/:id/matches', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Buyer not found');
    const buyer = await Buyer.findById(req.params.id).lean();
    if (!buyer) return notFound(res, 'Buyer not found');
    if (!canSeeBuyer(buyer, req.agent._id)) return forbidden(res);

    const me = req.agent._id;
    const candidates = await Property.find({
      listingType: INTENT_TO_LISTING[buyer.intent],
      $or: [{ listingAgent: me }, { managingAgent: me }, { sharedWith: me }],
    }).lean();
    const minScore = Number.isFinite(Number(req.query.minScore)) ? Number(req.query.minScore) : MIN_SCORE_DEFAULT;
    const matches = matchPropertiesForBuyer(buyer, candidates, minScore).slice(0, 50);
    return res.json({
      buyerId: String(buyer._id),
      minScore,
      total: matches.length,
      data: matches.map((m) => ({ score: m.score, reasons: m.reasons, property: m.property })),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
