'use strict';

const { recordAudit } = require('../services/audit');
const express = require('express');
const { Agent, Deal, Property } = require('../models');
const { requireAgent } = require('../middleware/auth');
const { canAccess, canEdit } = require('../services/access');
const { calculateCommission } = require('../services/commission');
const { assertValid, LISTING_TYPES } = require('../services/validate');
const { parsePaging, isObjectId, notFound, forbidden } = require('./helpers');

const router = express.Router();
router.use(requireAgent);

// Record a closed sale or lease and split the commission between the agents involved.
router.post('/', async (req, res, next) => {
  try {
    const body = req.body || {};
    const errors = {};
    if (!isObjectId(body.propertyId)) errors.propertyId = 'propertyId is required';
    if (typeof body.price !== 'number' || !(body.price >= 0)) errors.price = 'price must be a non-negative number';
    if (body.type !== undefined && !LISTING_TYPES.includes(body.type)) errors.type = "must be 'sale' or 'lease'";
    if (body.rate !== undefined && !(typeof body.rate === 'number' && body.rate > 0 && body.rate <= 1)) {
      errors.rate = 'rate must be a fraction greater than 0 and at most 1, e.g. 0.025';
    }
    if (body.sellingAgentId !== undefined && body.sellingAgentId !== null && !isObjectId(body.sellingAgentId)) {
      errors.sellingAgentId = 'sellingAgentId must be an agent id';
    }
    assertValid(errors);

    const property = await Property.findById(body.propertyId);
    if (!property) return notFound(res, 'Property not found');
    if (!canAccess(property, req.agent._id)) return forbidden(res);

    const type = body.type || property.listingType;
    let sellingAgent = null;
    if (body.sellingAgentId) {
      sellingAgent = await Agent.findById(body.sellingAgentId);
      if (!sellingAgent) return res.status(400).json({ error: 'sellingAgentId does not match an agent' });
    }

    const agents = { listing: property.listingAgent, selling: sellingAgent && sellingAgent._id, manager: property.managingAgent };
    const result = calculateCommission({ price: body.price, type, rate: body.rate, agents });

    const deal = await Deal.create({
      property: property._id,
      type,
      price: body.price,
      rate: result.rate,
      commissionTotal: result.total,
      shares: result.shares.map((s) => ({ role: s.role, agent: s.agentId, weight: s.weight, amount: s.amount })),
      closedAt: body.closedAt ? new Date(body.closedAt) : new Date(),
      recordedBy: req.agent._id,
    });

    if (canEdit(property, req.agent._id)) {
      property.status = type === 'sale' ? 'sold' : 'leased';
      await property.save();
    }
    await recordAudit({ actorId: req.agent._id, action: 'deal.create', entityType: 'Deal', entityId: deal._id, detail: { price: deal.price, commissionTotal: deal.commissionTotal } });
    return res.status(201).json(deal);
  } catch (err) {
    return next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const me = req.agent._id;
    const accessible = await Property.find({ $or: [{ listingAgent: me }, { managingAgent: me }, { sharedWith: me }] }, '_id').lean();
    const filter = { property: { $in: accessible.map((p) => p._id) } };
    const { limit, skip, page } = parsePaging(req.query);
    const [items, total] = await Promise.all([
      Deal.find(filter).sort({ closedAt: -1 }).skip(skip).limit(limit).lean(),
      Deal.countDocuments(filter),
    ]);
    return res.json({ data: items, page, limit, total });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
