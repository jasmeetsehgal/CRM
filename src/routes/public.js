'use strict';

const express = require('express');
const { Buyer, Inspection, Lead, Property } = require('../models');
const config = require('../config');
const { scoreLead, leadContext } = require('../services/lead-score');
const { loadScoringRules, assignLead } = require('../services/automation');
const { validateEnquiry, validateCheckin, assertValid } = require('../services/validate');
const { findOpenInspection, buyerDefaultsForListing } = require('../services/inspection');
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

    const draft = {
      name: body.name, email: body.email, phone: String(body.phone || '').trim() || undefined, intent: body.intent || 'general',
      message: body.message, source: 'website',
    };
    const scored = scoreLead(await loadScoringRules(), leadContext(draft, property));
    const assignedAgent = await assignLead(scored.score, property);

    const lead = await Lead.create({
      ...draft,
      property: property ? property._id : undefined,
      assignedAgent: assignedAgent || undefined,
      score: scored.score,
      scoreBand: scored.band,
      scoreReasons: scored.reasons,
    });
    return res.status(201).json({ id: lead.id, status: lead.status, message: 'Thanks, an agent will contact you shortly.' });
  } catch (err) {
    return next(err);
  }
});

// Open for inspection check-in, opened from the QR code on the listing. Creates or updates a buyer for the listing agent.
router.post('/properties/:id/checkin', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const body = req.body || {};
    assertValid(validateCheckin(body));

    const property = await Property.findOne({ _id: req.params.id, isPublic: true, status: { $in: PUBLIC_STATUSES } });
    if (!property) return notFound(res, 'Property not found');

    const inspections = await Inspection.find({ property: property._id }).lean();
    const open = findOpenInspection(inspections, new Date());
    if (!open) return res.status(409).json({ error: 'No inspection is open for this listing right now' });

    const email = body.email.toLowerCase().trim();
    const phone = String(body.phone || '').trim();
    let buyer = await Buyer.findOne({ owner: property.listingAgent, email });
    if (!buyer) {
      buyer = new Buyer({ name: body.name.trim(), email, phone: phone || undefined, owner: property.listingAgent,
        ...buyerDefaultsForListing(property) });
    }
    if (body.financeStatus) buyer.financeStatus = body.financeStatus;
    if (phone) buyer.phone = phone;
    await buyer.save();

    await Inspection.updateOne({ _id: open._id }, {
      $push: { attendees: { name: body.name.trim(), email, phone: phone || undefined, financeStatus: body.financeStatus || 'none', buyer: buyer._id } },
    });
    return res.status(201).json({ message: 'Thanks for coming. The agent will be in touch.', inspectionId: String(open._id) });
  } catch (err) {
    return next(err);
  }
});

// DEMO only: the mock realestate.com.au listing page reads a listing by its demo id. Off unless PORTAL_DEMO_MODE=true.
router.get('/demo/realestate/:externalId', async (req, res, next) => {
  try {
    if (!config.portal.demo) return notFound(res, 'Not found');
    const id = String(req.params.externalId || '');
    if (!/^DEMO-REA-[A-F0-9]{8}$/.test(id)) return notFound(res, 'Listing not found');
    const property = await Property.findOne({ 'portal.externalId': id, 'portal.status': 'published' })
      .select('address suburb postcode price listingType propertyType bedrooms bathrooms parking description features virtualTourUrl portal.externalId portal.publishedAt')
      .lean();
    if (!property) return notFound(res, 'Listing not found');
    return res.json({ demo: true, externalId: id, property });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
