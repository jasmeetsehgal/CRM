'use strict';

const express = require('express');
const { AssignmentRule, Lead, Property, ScoringRule } = require('../models');
const { requireAdmin } = require('../middleware/auth');
const { validateScoringRule, validateAssignmentRule, assertValid } = require('../services/validate');
const { scoreLead, leadContext } = require('../services/lead-score');
const { loadScoringRules } = require('../services/automation');
const { isObjectId, notFound } = require('./helpers');

// Admin only: scoring rules, assignment rules and recalculation.
const router = express.Router();
router.use(requireAdmin);

router.get('/scoring-rules', async (_req, res, next) => {
  try {
    return res.json({ data: await ScoringRule.find().sort({ _id: 1 }).lean() });
  } catch (err) {
    return next(err);
  }
});

router.post('/scoring-rules', async (req, res, next) => {
  try {
    const body = req.body || {};
    assertValid(validateScoringRule(body));
    const rule = await ScoringRule.create({
      field: body.field, op: body.op, value: body.value, weight: body.weight, label: body.label || '', active: body.active !== false,
    });
    return res.status(201).json(rule);
  } catch (err) {
    return next(err);
  }
});

router.delete('/scoring-rules/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Rule not found');
    const out = await ScoringRule.deleteOne({ _id: req.params.id });
    return out.deletedCount ? res.status(204).end() : notFound(res, 'Rule not found');
  } catch (err) {
    return next(err);
  }
});

router.get('/assignment-rules', async (_req, res, next) => {
  try {
    return res.json({ data: await AssignmentRule.find().sort({ priority: 1 }).lean() });
  } catch (err) {
    return next(err);
  }
});

router.post('/assignment-rules', async (req, res, next) => {
  try {
    const body = req.body || {};
    assertValid(validateAssignmentRule(body));
    const rule = await AssignmentRule.create({
      name: body.name,
      strategy: body.strategy,
      pool: body.strategy === 'fixed' ? [] : body.pool,
      fixedAgent: body.strategy === 'fixed' ? body.fixedAgentId : undefined,
      priority: body.priority,
      minScore: body.minScore === null ? undefined : body.minScore,
      active: body.active !== false,
    });
    return res.status(201).json(rule);
  } catch (err) {
    return next(err);
  }
});

router.delete('/assignment-rules/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Rule not found');
    const out = await AssignmentRule.deleteOne({ _id: req.params.id });
    return out.deletedCount ? res.status(204).end() : notFound(res, 'Rule not found');
  } catch (err) {
    return next(err);
  }
});

// Re-score every lead with the current rules. Use after changing scoring rules.
router.post('/recalculate-scores', async (_req, res, next) => {
  try {
    const rules = await loadScoringRules();
    const leads = await Lead.find().lean();
    const propertyIds = [...new Set(leads.filter((l) => l.property).map((l) => String(l.property)))];
    const props = await Property.find({ _id: { $in: propertyIds } }).lean();
    const byId = new Map(props.map((p) => [String(p._id), p]));

    const ops = leads.map((lead) => {
      const property = lead.property ? byId.get(String(lead.property)) : null;
      const s = scoreLead(rules, leadContext(lead, property));
      return { updateOne: { filter: { _id: lead._id }, update: { $set: { score: s.score, scoreBand: s.band, scoreReasons: s.reasons } } } };
    });
    if (ops.length) await Lead.bulkWrite(ops);
    return res.json({ updated: ops.length });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
