'use strict';

const { recordAudit } = require('../services/audit');
const express = require('express');
const { Inspection, Property } = require('../models');
const { requireAgent } = require('../middleware/auth');
const { validateInspection, assertValid } = require('../services/validate');
const { canAccess, canEdit } = require('../services/access');
const { parsePaging, isObjectId, notFound, forbidden } = require('./helpers');

const router = express.Router();
router.use(requireAgent);

// Schedule an open for inspection. Only the listing or managing agent can schedule one.
router.post('/', async (req, res, next) => {
  try {
    const body = req.body || {};
    assertValid(validateInspection(body));
    const property = await Property.findById(body.propertyId);
    if (!property) return notFound(res, 'Property not found');
    if (!canEdit(property, req.agent._id)) return forbidden(res, 'Only the listing or managing agent can schedule an inspection');
    const doc = await Inspection.create({
      property: property._id, host: req.agent._id, startsAt: body.startsAt, endsAt: body.endsAt,
    });
    await recordAudit({ actorId: req.agent._id, action: 'inspection.create', entityType: 'Inspection', entityId: doc._id });
    return res.status(201).json(doc);
  } catch (err) {
    return next(err);
  }
});

// Inspections for listings this agent can access, optionally for one property.
router.get('/', async (req, res, next) => {
  try {
    const me = req.agent._id;
    const accessible = await Property.find({ $or: [{ listingAgent: me }, { managingAgent: me }, { sharedWith: me }] }, '_id').lean();
    const ids = accessible.map((p) => p._id);
    const filter = { property: { $in: ids } };
    if (req.query.propertyId) {
      if (!isObjectId(req.query.propertyId)) return notFound(res, 'Property not found');
      filter.property = req.query.propertyId;
    }
    const { limit, skip, page } = parsePaging(req.query);
    const [items, total] = await Promise.all([
      Inspection.find(filter).sort({ startsAt: -1 }).skip(skip).limit(limit).lean(),
      Inspection.countDocuments(filter),
    ]);
    return res.json({ data: items, page, limit, total });
  } catch (err) {
    return next(err);
  }
});

// One inspection, with its attendee register.
router.get('/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Inspection not found');
    const inspection = await Inspection.findById(req.params.id).lean();
    if (!inspection) return notFound(res, 'Inspection not found');
    const property = await Property.findById(inspection.property).lean();
    if (!property || !canAccess(property, req.agent._id)) return forbidden(res);
    return res.json(inspection);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
