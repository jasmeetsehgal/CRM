'use strict';

const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const config = require('../config');
const { Agent, CalendarEvent, CalendarConnection, Lead, Property } = require('../models');
const { requireAgent } = require('../middleware/auth');
const { recordAudit } = require('../services/audit');
const { assertValid } = require('../services/validate');
const { canAccess } = require('../services/access');
const { validateCalendarEvent, resolveTimes, buildAlerts } = require('../services/calendar');
const { buildIcs, parseIcs } = require('../services/ics');
const { encryptSecret, decryptSecret, signState, verifyState } = require('../services/secrets');
const { adapters, pushEvents } = require('../services/calendar-sync');
const { isObjectId, notFound, forbidden } = require('./helpers');

const router = express.Router();
const DAY = 24 * 3600e3;
const PROVIDERS = ['google', 'outlook'];
const UPDATABLE = ['title', 'startsAt', 'endsAt', 'location', 'notes', 'status', 'leadId', 'propertyId'];

// ---- Public routes. iCloud and the OAuth redirect cannot send an API key, so these check their own tokens.

// Personal ICS feed. Subscribe to it from iCloud Calendar with webcal:// (URL from POST /feed-token).
router.get('/feed.ics', async (req, res, next) => {
  try {
    const token = String(req.query.token || '');
    if (!token) return res.status(401).json({ error: 'Missing feed token' });
    const agent = await Agent.findOne({ calendarFeedHash: Agent.hashKey(token) }).lean();
    if (!agent) return res.status(401).json({ error: 'Invalid feed token' });
    const now = Date.now();
    const events = await CalendarEvent.find({
      agent: agent._id, startsAt: { $gte: new Date(now - 30 * DAY), $lte: new Date(now + 365 * DAY) },
    }).sort({ startsAt: 1 }).lean();
    res.type('text/calendar; charset=utf-8');
    return res.send(buildIcs({ name: `CRM: ${agent.name}`, events }));
  } catch (err) {
    return next(err);
  }
});

// OAuth redirect target for Google and Outlook. The state value was signed when the agent asked to connect.
router.get('/connections/:provider/callback', async (req, res, next) => {
  try {
    const { provider } = req.params;
    const adapter = adapters()[provider];
    if (!adapter) return notFound(res, 'Unknown calendar provider');
    if (!config.calendar.tokenKey) return res.status(503).json({ error: 'CALENDAR_TOKEN_KEY is not configured' });
    const state = verifyState(req.query.state, config.calendar.tokenKey);
    if (!state || state.provider !== provider) return res.status(400).json({ error: 'Invalid or expired state' });
    if (req.query.error) return res.status(400).json({ error: `Provider refused: ${req.query.error}` });
    if (!req.query.code) return res.status(400).json({ error: 'Missing authorization code' });

    const tokens = await adapter.exchangeCode(String(req.query.code));
    const existing = await CalendarConnection.findOne({ agent: state.agentId }).select('+refreshTokenEnc').lean();
    const refresh = tokens.refreshToken || (existing && existing.refreshTokenEnc
      ? decryptSecret(existing.refreshTokenEnc, config.calendar.tokenKey) : null);
    if (!refresh) return res.status(400).json({ error: 'No refresh token received. Disconnect and connect again.' });

    await CalendarConnection.findOneAndUpdate(
      { agent: state.agentId, provider },
      {
        agent: state.agentId,
        provider,
        accessTokenEnc: encryptSecret(tokens.accessToken, config.calendar.tokenKey),
        refreshTokenEnc: encryptSecret(refresh, config.calendar.tokenKey),
        expiresAt: tokens.expiresAt,
        lastError: null,
      },
      { upsert: true, new: true }
    );
    await recordAudit({ actorId: state.agentId, action: 'calendar.connect', entityType: 'CalendarConnection', detail: { provider } });
    return res.json({ connected: provider });
  } catch (err) {
    return next(err);
  }
});

// ---- Agent routes

router.use(requireAgent);

async function leadAllowed(leadId, agentId) {
  const lead = await Lead.findById(leadId).lean();
  if (!lead) return 'Lead not found';
  if (lead.assignedAgent && String(lead.assignedAgent) === String(agentId)) return null;
  const property = lead.property ? await Property.findById(lead.property).lean() : null;
  if (property && canAccess(property, agentId)) return null;
  return 'You do not have access to this lead';
}

async function propertyAllowed(propertyId, agentId) {
  const property = await Property.findById(propertyId).lean();
  if (!property) return 'Property not found';
  if (!canAccess(property, agentId)) return 'You do not have access to this property';
  return null;
}

/** Checks lead and property ids on a body. Returns an error message or null. */
async function checkLinks(body, agentId) {
  if (body.leadId) { const m = await leadAllowed(body.leadId, agentId); if (m) return { leadId: m }; }
  if (body.propertyId) { const m = await propertyAllowed(body.propertyId, agentId); if (m) return { propertyId: m }; }
  return null;
}

// Create an appointment or follow-up for this agent.
router.post('/events', async (req, res, next) => {
  try {
    const body = req.body || {};
    assertValid(validateCalendarEvent(body));
    const linkErrors = await checkLinks(body, req.agent._id);
    if (linkErrors) return res.status(linkErrors.leadId || linkErrors.propertyId ? 403 : 400).json({ error: 'Link not allowed', details: linkErrors });
    const { startsAt, endsAt } = resolveTimes(body);
    const _id = new mongoose.Types.ObjectId();
    const doc = await CalendarEvent.create({
      _id,
      kind: body.kind,
      title: body.title.trim(),
      startsAt,
      endsAt,
      agent: req.agent._id,
      lead: body.leadId || undefined,
      property: body.propertyId || undefined,
      location: body.location || '',
      notes: body.notes || '',
      uid: `${_id}@crm.local`,
    });
    await recordAudit({ actorId: req.agent._id, action: 'calendar.create', entityType: 'CalendarEvent', entityId: doc._id, detail: { kind: doc.kind } });
    return res.status(201).json(doc);
  } catch (err) {
    return next(err);
  }
});

// Events between two dates (ISO strings). Defaults to 7 days back and 60 days ahead.
router.get('/events', async (req, res, next) => {
  try {
    const now = Date.now();
    const from = req.query.from ? new Date(req.query.from) : new Date(now - 7 * DAY);
    const to = req.query.to ? new Date(req.query.to) : new Date(now + 60 * DAY);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return res.status(400).json({ error: 'from and to must be dates' });
    if (to <= from) return res.status(400).json({ error: 'to must be after from' });
    const filter = { agent: req.agent._id, startsAt: { $gte: from, $lt: to } };
    if (req.query.kind) {
      if (!['appointment', 'follow_up'].includes(req.query.kind)) return res.status(400).json({ error: 'kind must be appointment or follow_up' });
      filter.kind = req.query.kind;
    }
    const data = await CalendarEvent.find(filter).sort({ startsAt: 1 }).limit(500).lean();
    return res.json({ data, total: data.length, from, to });
  } catch (err) {
    return next(err);
  }
});

// Dashboard alerts: appointments coming up, follow-ups due soon, and overdue follow-ups.
router.get('/alerts', async (req, res, next) => {
  try {
    const hours = Math.min(Math.max(parseInt(req.query.hours, 10) || 48, 1), 24 * 14);
    const now = new Date();
    const events = await CalendarEvent.find({
      agent: req.agent._id,
      status: 'scheduled',
      startsAt: { $gte: new Date(now.getTime() - 30 * DAY), $lte: new Date(now.getTime() + hours * 3600e3) },
    }).sort({ startsAt: 1 }).lean();
    return res.json(buildAlerts(events, now, hours));
  } catch (err) {
    return next(err);
  }
});

router.get('/events/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Event not found');
    const doc = await CalendarEvent.findById(req.params.id).lean();
    if (!doc) return notFound(res, 'Event not found');
    if (String(doc.agent) !== String(req.agent._id)) return forbidden(res);
    return res.json(doc);
  } catch (err) {
    return next(err);
  }
});

// Edit an event you own. Send only the fields that change.
router.patch('/events/:id', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Event not found');
    const doc = await CalendarEvent.findById(req.params.id);
    if (!doc) return notFound(res, 'Event not found');
    if (String(doc.agent) !== String(req.agent._id)) return forbidden(res, 'Only the owner can edit this event');
    const body = req.body || {};
    const merged = {
      title: body.title ?? doc.title,
      startsAt: body.startsAt ?? doc.startsAt,
      endsAt: body.endsAt ?? doc.endsAt,
      status: body.status ?? doc.status,
    };
    assertValid(validateCalendarEvent(merged, { kind: doc.kind }));
    if (body.status !== undefined && !['scheduled', 'done'].includes(body.status)) {
      return res.status(400).json({ error: 'Use POST /events/:id/cancel to cancel an event' });
    }
    const linkErrors = await checkLinks(body, req.agent._id);
    if (linkErrors) return res.status(403).json({ error: 'Link not allowed', details: linkErrors });
    for (const key of UPDATABLE) {
      if (body[key] === undefined) continue;
      if (key === 'leadId') doc.lead = body.leadId || undefined;
      else if (key === 'propertyId') doc.property = body.propertyId || undefined;
      else if (key === 'startsAt' || key === 'endsAt') doc[key] = new Date(body[key]);
      else doc[key] = body[key];
    }
    await doc.save();
    await recordAudit({ actorId: req.agent._id, action: 'calendar.update', entityType: 'CalendarEvent', entityId: doc._id, detail: { fields: Object.keys(body) } });
    return res.json(doc);
  } catch (err) {
    return next(err);
  }
});

// Cancel an event. It stays in the database so that a later sync can remove the provider copy.
router.post('/events/:id/cancel', async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return notFound(res, 'Event not found');
    const doc = await CalendarEvent.findById(req.params.id);
    if (!doc) return notFound(res, 'Event not found');
    if (String(doc.agent) !== String(req.agent._id)) return forbidden(res, 'Only the owner can cancel this event');
    doc.status = 'cancelled';
    await doc.save();
    await recordAudit({ actorId: req.agent._id, action: 'calendar.cancel', entityType: 'CalendarEvent', entityId: doc._id });
    return res.json(doc);
  } catch (err) {
    return next(err);
  }
});

// Create or rotate the personal ICS feed token. The URL is shown once; only a hash is stored.
router.post('/feed-token', async (req, res, next) => {
  try {
    const token = crypto.randomBytes(32).toString('base64url');
    await Agent.updateOne({ _id: req.agent._id }, { calendarFeedHash: Agent.hashKey(token) });
    await recordAudit({ actorId: req.agent._id, action: 'calendar.feed_token', entityType: 'Agent', entityId: req.agent._id });
    const feedUrl = `${config.publicBaseUrl.replace(/\/$/, '')}/api/calendar/feed.ics?token=${token}`;
    return res.status(201).json({
      feedUrl,
      webcalUrl: feedUrl.replace(/^https?:/, 'webcal:'),
      note: 'Save this URL now. It is not shown again. Rotating it stops the old URL working.',
    });
  } catch (err) {
    return next(err);
  }
});

// Import an .ics file (Content-Type: text/calendar). Each event is created as an appointment, once per UID.
router.post('/import', express.text({ type: ['text/calendar', 'text/plain'], limit: '500kb' }), async (req, res, next) => {
  try {
    const parsed = parseIcs(typeof req.body === 'string' ? req.body : '').slice(0, 500);
    let created = 0;
    let skipped = 0;
    for (const e of parsed) {
      const importUid = e.uid || `${e.startsAt.toISOString()}|${e.title}`;
      if (await CalendarEvent.exists({ agent: req.agent._id, importUid })) { skipped += 1; continue; }
      const _id = new mongoose.Types.ObjectId();
      await CalendarEvent.create({
        _id,
        kind: 'appointment',
        title: e.title,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        location: e.location,
        notes: e.notes,
        agent: req.agent._id,
        uid: `${_id}@crm.local`,
        importUid,
      });
      created += 1;
    }
    await recordAudit({ actorId: req.agent._id, action: 'calendar.import', entityType: 'CalendarEvent', detail: { created, skipped } });
    return res.json({ created, skipped, total: parsed.length });
  } catch (err) {
    return next(err);
  }
});

// ---- Provider connections

router.get('/connections', async (req, res, next) => {
  try {
    const all = adapters();
    const rows = await CalendarConnection.find({ agent: req.agent._id }).lean();
    const data = PROVIDERS.map((provider) => {
      const row = rows.find((r) => r.provider === provider);
      return {
        provider,
        enabled: all[provider].isEnabled(),
        connected: Boolean(row),
        lastSyncedAt: row ? row.lastSyncedAt : null,
        lastError: row ? row.lastError || null : null,
      };
    });
    return res.json({ data, tokenKeyConfigured: Boolean(config.calendar.tokenKey), demo: Boolean(config.calendar.demoMode) });
  } catch (err) {
    return next(err);
  }
});

// Starts the OAuth flow. Returns the provider's consent URL, which the agent opens in a browser.
router.get('/connections/:provider/start', async (req, res, next) => {
  try {
    const adapter = adapters()[req.params.provider];
    if (!adapter) return notFound(res, 'Unknown calendar provider');
    if (!adapter.isEnabled()) return res.status(503).json({ error: `${req.params.provider} sync is not configured` });
    if (!config.calendar.tokenKey) return res.status(503).json({ error: 'CALENDAR_TOKEN_KEY is not configured' });
    const state = signState({ agentId: String(req.agent._id), provider: req.params.provider }, config.calendar.tokenKey);
    return res.json({ authorizeUrl: adapter.authorizeUrl(state) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/connections/:provider', async (req, res, next) => {
  try {
    if (!PROVIDERS.includes(req.params.provider)) return notFound(res, 'Unknown calendar provider');
    await CalendarConnection.deleteOne({ agent: req.agent._id, provider: req.params.provider });
    await recordAudit({ actorId: req.agent._id, action: 'calendar.disconnect', entityType: 'CalendarConnection', detail: { provider: req.params.provider } });
    return res.json({ disconnected: req.params.provider, note: 'Events already sent to the provider are not deleted there.' });
  } catch (err) {
    return next(err);
  }
});

// Push this agent's events to each connected provider. Refreshes expired access tokens first.
router.post('/sync', async (req, res, next) => {
  try {
    const key = config.calendar.tokenKey;
    if (!key) return res.status(503).json({ error: 'CALENDAR_TOKEN_KEY is not configured' });
    const all = adapters();
    const connections = await CalendarConnection.find({ agent: req.agent._id }).select('+accessTokenEnc +refreshTokenEnc');
    const events = await CalendarEvent.find({
      agent: req.agent._id,
      $or: [
        { status: 'scheduled', startsAt: { $gte: new Date(Date.now() - 30 * DAY) } },
        { status: 'cancelled', $or: [{ 'remoteIds.google': { $exists: true } }, { 'remoteIds.outlook': { $exists: true } }] },
      ],
    }).limit(1000);

    const results = [];
    for (const conn of connections) {
      const adapter = all[conn.provider];
      if (!adapter || !adapter.isEnabled()) {
        results.push({ provider: conn.provider, skipped: 'provider is not configured' });
        continue;
      }
      try {
        let accessToken;
        if (!conn.expiresAt || conn.expiresAt.getTime() < Date.now() + 60e3) {
          const refreshed = await adapter.refresh(decryptSecret(conn.refreshTokenEnc, key));
          accessToken = refreshed.accessToken;
          conn.accessTokenEnc = encryptSecret(accessToken, key);
          conn.expiresAt = refreshed.expiresAt;
          if (refreshed.refreshToken) conn.refreshTokenEnc = encryptSecret(refreshed.refreshToken, key);
        } else {
          accessToken = decryptSecret(conn.accessTokenEnc, key);
        }
        const out = await pushEvents({ adapter, accessToken, events });
        for (const r of out.remoteIds) {
          const update = r.remoteId ? { [`remoteIds.${conn.provider}`]: r.remoteId } : { $unset: { [`remoteIds.${conn.provider}`]: 1 } };
          await CalendarEvent.updateOne({ _id: r.eventId }, update);
        }
        conn.lastSyncedAt = new Date();
        conn.lastError = out.failed ? `${out.failed} event(s) failed` : null;
        await conn.save();
        results.push({ provider: conn.provider, created: out.created, updated: out.updated, removed: out.removed, failed: out.failed, errors: out.errors });
      } catch (err) {
        conn.lastError = err.message.slice(0, 300);
        await conn.save();
        results.push({ provider: conn.provider, error: err.message });
      }
    }
    await recordAudit({ actorId: req.agent._id, action: 'calendar.sync', entityType: 'Agent', entityId: req.agent._id, detail: { providers: results.map((r) => r.provider) } });
    return res.json({ results, eventsConsidered: events.length });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
