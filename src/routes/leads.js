'use strict';

const { recordAudit } = require('../services/audit');
const express = require('express');
const { Agent, Lead, Property } = require('../models');
const { requireAgent } = require('../middleware/auth');
const { canAccess } = require('../services/access');
const { assertValid } = require('../services/validate');
const { parsePaging, isObjectId, notFound, forbidden } = require('./helpers');

const router = express.Router();
router.use(requireAgent);

const LEAD_STATUS = ['new', 'contacted', 'qualified', 'closed'];

// Leads for properties this agent can access, plus leads assigned to them.
router.get('/', async (req, res, next) => {
  try {
    const me = req.agent._id;
    const accessible = await Property.find({ $or: [{ listingAgent: me }, { managingAgent: me }, { sharedWith: me }] }, '_id').lean();
    const filter = { $or: [{ assignedAgent: me }, { property: { $in: accessible.map((p) => p._id) } }] };
    if (req.query.status) filter.status = req.query.status;
    const { limit, skip, page } = parsePaging(req.query);
    const [items, total] = await Promise.all([
      Lead.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('property', 'address suburb price').lean(),
      Lead.countDocuments(filter),
    ]);
    return res.json({ data: items, page, limit, total });
  } catch (err) {
    return next(err);
  }
});

// Update a lead's status, add a note, or reassign it to another agent.
router.patch('/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Lead not found');
    const lead = await Lead.findById(req.params.id);
    if (!lead) return notFound(res, 'Lead not found');

    const property = lead.property ? await Property.findById(lead.property) : null;
    const allowed = (lead.assignedAgent && String(lead.assignedAgent) === String(req.agent._id)) ||
      (property && canAccess(property, req.agent._id));
    if (!allowed) return forbidden(res);

    const body = req.body || {};
    const errors = {};
    if (body.status !== undefined && !LEAD_STATUS.includes(body.status)) errors.status = `must be one of ${LEAD_STATUS.join(', ')}`;
    if (body.assignedAgentId !== undefined && !isObjectId(body.assignedAgentId)) errors.assignedAgentId = 'must be an agent id';
    assertValid(errors);

    if (body.assignedAgentId !== undefined) {
      if (!(await Agent.exists({ _id: body.assignedAgentId }))) return res.status(400).json({ error: 'assignedAgentId does not match an agent' });
      lead.assignedAgent = body.assignedAgentId;
    }
    if (body.status) lead.status = body.status;
    if (body.note) lead.notes.push({ body: String(body.note), agent: req.agent._id });
    await lead.save();
    await recordAudit({ actorId: req.agent._id, action: 'lead.update', entityType: 'Lead', entityId: lead._id, detail: { status: body.status, assignedAgentId: body.assignedAgentId } });
    return res.json(lead);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
