'use strict';

const express = require('express');
const config = require('../config');
const { Property } = require('../models');
const { safeEqual } = require('../middleware/auth');
const { buildReaxml } = require('../services/reaxml');

const router = express.Router();

// Portal feed. Needs FEED_TOKEN in the environment and the same value in ?token=.
router.get('/reaxml', async (req, res, next) => {
  try {
    if (!config.feedToken) return res.status(503).json({ error: 'FEED_TOKEN is not configured' });
    if (!safeEqual(req.query.token || '', config.feedToken)) return res.status(401).json({ error: 'Invalid feed token' });
    const properties = await Property.find({ isPublic: true, status: { $in: ['active', 'under_offer'] } }).lean();
    res.type('application/xml');
    return res.send(buildReaxml(properties));
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
