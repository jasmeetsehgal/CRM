'use strict';

const { recordAudit } = require('../services/audit');
const express = require('express');
const { Agent, Buyer, MatchAlert, Property } = require('../models');
const { renderMatchAlert } = require('../services/alerts');
const { requireAgent } = require('../middleware/auth');
const { validateProperty, assertValid } = require('../services/validate');
const { canAccess, canEdit, isListingAgent } = require('../services/access');
const { matchBuyersForProperty, MIN_SCORE_DEFAULT } = require('../services/match');
const { checkinUrl, qrSvg } = require('../services/qr');
const { isFeedable } = require('../services/reaxml');
const { publishListing, PortalError, portalStatus } = require('../services/portal-publish');
const config = require('../config');
const { parsePaging, isObjectId, notFound, forbidden, propertyFilter } = require('./helpers');

const router = express.Router();
router.use(requireAgent);

function applyCoordinates(body, target) {
  if (body.lat !== undefined && body.lng !== undefined) {
    target.location = { type: 'Point', coordinates: [Number(body.lng), Number(body.lat)] };
  }
}

// List properties this agent can access (own, managed, or shared with them).
router.get('/', async (req, res, next) => {
  try {
    const me = req.agent._id;
    const access = { $or: [{ listingAgent: me }, { managingAgent: me }, { sharedWith: me }] };
    const filter = { $and: [access, propertyFilter(req.query)] };
    const { limit, skip, page } = parsePaging(req.query);
    const [items, total] = await Promise.all([
      Property.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Property.countDocuments(filter),
    ]);
    return res.json({ data: items, page, limit, total });
  } catch (err) {
    return next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const body = req.body || {};
    assertValid(validateProperty(body));
    const doc = new Property({
      address: body.address,
      suburb: body.suburb,
      state: body.state || 'NSW',
      postcode: String(body.postcode),
      listingType: body.listingType,
      propertyType: body.propertyType,
      status: body.status || 'active',
      price: body.price,
      bedrooms: body.bedrooms,
      bathrooms: body.bathrooms,
      parking: body.parking,
      landArea: body.landArea,
      floorArea: body.floorArea,
      description: body.description || '',
      features: body.features || [],
      images: body.images || [],
      isPublic: body.isPublic !== false,
      listingAgent: req.agent._id,
    });
    applyCoordinates(body, doc);
    await doc.save();
    await recordAudit({ actorId: req.agent._id, action: 'property.create', entityType: 'Property', entityId: doc._id });
    return res.status(201).json(doc);
  } catch (err) {
    return next(err);
  }
});

// Whether the realestate.com.au publish adapter is switched on and configured. Nothing is sent by this call.
router.get('/portal/status', (_req, res) => res.json(portalStatus(config.portal)));

router.get('/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const property = await Property.findById(req.params.id).populate('sharedWith', 'name email agency');
    if (!property) return notFound(res, 'Property not found');
    if (!canAccess(property, req.agent._id)) return forbidden(res);
    return res.json(property);
  } catch (err) {
    return next(err);
  }
});

// Update a property. Only the listing or managing agent may edit. Only the listing agent may appoint a manager.
router.patch('/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const property = await Property.findById(req.params.id);
    if (!property) return notFound(res, 'Property not found');
    if (!canEdit(property, req.agent._id)) return forbidden(res, 'Only the listing or managing agent can edit this property');

    const body = req.body || {};
    assertValid(validateProperty(body, { partial: true }));

    const editable = [
      'address', 'suburb', 'state', 'postcode', 'listingType', 'propertyType', 'status', 'price',
      'bedrooms', 'bathrooms', 'parking', 'landArea', 'floorArea', 'description', 'features', 'images', 'isPublic', 'virtualTourUrl',
    ];
    for (const key of editable) if (body[key] !== undefined) property[key] = body[key];
    applyCoordinates(body, property);

    if (body.managingAgentId !== undefined) {
      if (!isListingAgent(property, req.agent._id)) return forbidden(res, 'Only the listing agent can appoint a manager');
      if (body.managingAgentId === null) {
        property.managingAgent = undefined;
      } else {
        if (!isObjectId(body.managingAgentId) || !(await Agent.exists({ _id: body.managingAgentId }))) {
          return res.status(400).json({ error: 'managingAgentId does not match an agent' });
        }
        property.managingAgent = body.managingAgentId;
      }
    }

    await property.save();
    await recordAudit({ actorId: req.agent._id, action: 'property.update', entityType: 'Property', entityId: property._id, detail: { fields: Object.keys(body) } });
    return res.json(property);
  } catch (err) {
    return next(err);
  }
});

// Share a property with other agents. Only the listing agent can share.
router.post('/:id/share', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const property = await Property.findById(req.params.id);
    if (!property) return notFound(res, 'Property not found');
    if (!isListingAgent(property, req.agent._id)) return forbidden(res, 'Only the listing agent can share this property');

    const ids = Array.isArray((req.body || {}).agentIds) ? req.body.agentIds : [];
    if (ids.length === 0 || !ids.every(isObjectId)) {
      return res.status(400).json({ error: 'agentIds must be a non-empty array of agent ids' });
    }
    const found = await Agent.find({ _id: { $in: ids } }, '_id').lean();
    if (found.length !== new Set(ids).size) return res.status(400).json({ error: 'One or more agents do not exist' });

    const existing = new Set(property.sharedWith.map(String));
    ids.forEach((id) => existing.add(String(id)));
    property.sharedWith = [...existing].filter((id) => id !== String(property.listingAgent));
    await property.save();
    await recordAudit({ actorId: req.agent._id, action: 'property.share', entityType: 'Property', entityId: property._id, detail: { agentIds: ids } });
    return res.json({ id: property.id, sharedWith: property.sharedWith });
  } catch (err) {
    return next(err);
  }
});

// Buyers this agent owns or is assigned who suit this property (reverse match).
router.get('/:id/matches', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const property = await Property.findById(req.params.id).lean();
    if (!property) return notFound(res, 'Property not found');
    if (!canAccess(property, req.agent._id)) return forbidden(res);

    const me = req.agent._id;
    const buyers = await Buyer.find({ $or: [{ owner: me }, { assignedAgent: me }] }).lean();
    const minScore = Number.isFinite(Number(req.query.minScore)) ? Number(req.query.minScore) : MIN_SCORE_DEFAULT;
    const matches = matchBuyersForProperty(property, buyers, minScore).slice(0, 50);
    return res.json({
      propertyId: String(property._id),
      minScore,
      total: matches.length,
      data: matches.map((m) => ({ score: m.score, reasons: m.reasons, buyer: m.buyer })),
    });
  } catch (err) {
    return next(err);
  }
});

// Printable QR code that opens the check-in page for this listing.
router.get('/:id/qr', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const property = await Property.findById(req.params.id).lean();
    if (!property) return notFound(res, 'Property not found');
    if (!canAccess(property, req.agent._id)) return forbidden(res);
    const url = checkinUrl(config.publicBaseUrl, String(property._id));
    const svg = await qrSvg(url);
    return res.json({ propertyId: String(property._id), url, svg });
  } catch (err) {
    return next(err);
  }
});

// Queue a match alert for each buyer you own or manage who suits this listing. Only the listing or managing agent can queue alerts.
// A buyer and listing pair gets at most one alert.
router.post('/:id/match-alerts', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const property = await Property.findById(req.params.id).lean();
    if (!property) return notFound(res, 'Property not found');
    if (!canEdit(property, req.agent._id)) return forbidden(res, 'Only the listing or managing agent can send alerts');

    const me = req.agent._id;
    const minScore = Number.isFinite(Number((req.body || {}).minScore)) ? Number(req.body.minScore) : MIN_SCORE_DEFAULT;
    const buyers = await Buyer.find({ $or: [{ owner: me }, { assignedAgent: me }], email: { $ne: '' } }).lean();
    const matches = matchBuyersForProperty(property, buyers, minScore);
    let queued = 0;
    let skipped = 0;
    for (const m of matches) {
      const { subject, body } = renderMatchAlert({ buyer: m.buyer, property, score: m.score, reasons: m.reasons });
      try {
        await MatchAlert.create({
          buyer: m.buyer._id, property: property._id, score: m.score, reasons: m.reasons,
          recipient: m.buyer.email, subject, body, createdBy: me,
        });
        queued += 1;
      } catch (err) {
        if (err.code === 11000) skipped += 1;
        else throw err;
      }
    }
    return res.status(201).json({ propertyId: String(property._id), queued, skipped });
  } catch (err) {
    return next(err);
  }
});

// Publish this listing to the portal endpoint. Only live, public listings can be published.
router.post('/:id/publish', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const property = await Property.findById(req.params.id);
    if (!property) return notFound(res, 'Property not found');
    if (!canEdit(property, req.agent._id)) return forbidden(res, 'Only the listing or managing agent can publish this property');
    if (!isFeedable(property)) return res.status(409).json({ error: 'Only live, public listings can be published' });

    property.portal = { ...(property.portal ? property.portal.toObject() : {}), lastAttemptAt: new Date() };
    try {
      const result = await publishListing(property.toObject(), { config: config.portal });
      property.portal.status = 'published';
      property.portal.externalId = result.externalId || undefined;
      property.portal.url = result.url || undefined;
      property.portal.publishedAt = new Date();
      property.portal.lastError = undefined;
    } catch (err) {
      if (err instanceof PortalError && err.status === 503) return res.status(503).json({ error: err.message });
      if (!(err instanceof PortalError)) throw err;
      property.portal.status = 'failed';
      property.portal.lastError = err.message;
    }
    await property.save();
    await recordAudit({ actorId: req.agent._id, action: 'property.publish', entityType: 'Property', entityId: property._id, detail: { status: property.portal.status } });
    if (property.portal.status === 'failed') return res.status(502).json({ publish: property.portal });
    return res.json({ publish: property.portal });
  } catch (err) {
    return next(err);
  }
});

// Current publish status for a listing you can access.
router.get('/:id/publish-status', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Property not found');
    const property = await Property.findById(req.params.id).lean();
    if (!property) return notFound(res, 'Property not found');
    if (!canAccess(property, req.agent._id)) return forbidden(res);
    return res.json({ publish: property.portal || { status: 'unpublished' } });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
