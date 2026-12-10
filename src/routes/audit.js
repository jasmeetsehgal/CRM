'use strict';

const express = require('express');
const { AuditLog } = require('../models');
const { requireAgent, requirePrincipal } = require('../middleware/auth');
const { parsePaging } = require('./helpers');

const router = express.Router();
router.use(requireAgent, requirePrincipal);

// Audit trail, newest first. Filter with entityType, entityId, actor or action.
router.get('/', async (req, res, next) => {
  try {
    const filter = {};
    for (const key of ['entityType', 'entityId', 'action']) if (req.query[key]) filter[key] = req.query[key];
    if (req.query.actor) filter.actor = req.query.actor;
    const { limit, skip, page } = parsePaging(req.query);
    const [items, total] = await Promise.all([
      AuditLog.find(filter).sort({ at: -1 }).skip(skip).limit(limit).lean(),
      AuditLog.countDocuments(filter),
    ]);
    return res.json({ data: items, page, limit, total });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
