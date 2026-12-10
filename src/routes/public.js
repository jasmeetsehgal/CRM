'use strict';

const express = require('express');
const { Lead, Property } = require('../models');
const { validateEnquiry, assertValid } = require('../services/validate');
const { parsePaging, isObjectId, notFound, propertyFilter } = require('./helpers');

const router = express.Router();
const PUBLIC_STATUSES = ['active', 'under_offer'];

// Website search: only public, live listings are returned. No authentication required.
router.get('/properties', async (req, res, next) => {
  try {
    const filter = { $and: [{ isPublic: true, status: { $in: PUBLIC_STATUSES } }, propertyFilter(req.query)] };
    const { limit, skip, page } = parsePaging(req.query);
    const [items, total] = await Promise.all([
      Property.find(filter)
        .select('-sharedWith -listingAgent -managingAgent')
        .sort({ price: -1 }).skip(skip).limit(limit).lean(),
      Property.countDocuments(filter),
    ]);
    return res.json({ data: items, page, limit, total });
  } catch (err) {
    return next(err);
  }
});

router.get('/properties/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const property = await Property.findOne({ _id: req.params.id, isPublic: true, status: { $in: PUBLIC_STATUSES } })
      .select('-sharedWith -listingAgent -managingAgent').lean();
    if (!property) return notFound(res, 'Property not found');
    return res.json(property);
  } catch (err) {
    return next(err);
  }
});

// Website intake form. Creates a lead and assigns it to the listing agent when a property is given.
router.post('/enquiries', async (req, res, next) => {
  try {
    const body = req.body || {};
    assertValid(validateEnquiry(body));

    let property = null;
    if (body.propertyId) {
      if (!isObjectId(body.propertyId)) return res.status(400).json({ error: 'propertyId is invalid' });
      property = await Property.findOne({ _id: body.propertyId, isPublic: true, status: { $in: PUBLIC_STATUSES } });
      if (!property) return notFound(res, 'Property not found');
    }

    const lead = await Lead.create({
      name: body.name,
      email: body.email,
      phone: body.phone,
      intent: body.intent || 'general',
      message: body.message,
      source: 'website',
      property: property ? property._id : undefined,
      assignedAgent: property ? property.listingAgent : undefined,
    });
    return res.status(201).json({ id: lead.id, status: lead.status, message: 'Thanks, an agent will contact you shortly.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
