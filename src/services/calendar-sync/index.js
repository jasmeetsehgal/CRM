'use strict';

/**
 * Calendar sync registry and orchestration. Providers sit behind one interface:
 *   isEnabled(), authorizeUrl(state), exchangeCode(code), refresh(refreshToken),
 *   upsert(event, {accessToken, remoteId}) -> remoteId, remove(remoteId, {accessToken})
 * Sync is one way for now: CRM events are pushed to the provider. Nothing is read back from it.
 */

const config = require('../../config');
const { createGoogleAdapter } = require('./google');
const { createOutlookAdapter } = require('./outlook');
const { createDemoAdapter } = require('./demo');

// In demo mode both providers are local sandboxes. The real adapters are never built, so no request can reach Google or Microsoft.
function adapters(cfg = config.calendar) {
  if (cfg.demoMode) return { google: createDemoAdapter('google'), outlook: createDemoAdapter('outlook') };
  return {
    google: createGoogleAdapter(cfg.google),
    outlook: createOutlookAdapter(cfg.outlook),
  };
}

/**
 * Pushes events to one provider. Returns the counts and the remote ids to store.
 * Accepts an access token already refreshed by the caller. Errors are collected per event, not thrown.
 * @param {object} p
 * @param {object} p.adapter       One adapter from adapters().
 * @param {string} p.accessToken
 * @param {Array}  p.events        CalendarEvent docs. status 'cancelled' removes the remote copy.
 * @param {Function} [p.fetchImpl]
 */
async function pushEvents({ adapter, accessToken, events, fetchImpl }) {
  const out = { created: 0, updated: 0, removed: 0, failed: 0, remoteIds: [], errors: [] };
  for (const e of events) {
    const remoteId = e.remoteIds ? e.remoteIds[adapter.provider] : undefined;
    try {
      if (e.status === 'cancelled') {
        if (remoteId) {
          await adapter.remove(remoteId, { accessToken, fetchImpl });
          out.removed += 1;
          out.remoteIds.push({ eventId: e._id, provider: adapter.provider, remoteId: null });
        }
        continue;
      }
      if (e.status !== 'scheduled') continue;
      const id = await adapter.upsert(e, { accessToken, remoteId, fetchImpl });
      if (remoteId) out.updated += 1; else out.created += 1;
      out.remoteIds.push({ eventId: e._id, provider: adapter.provider, remoteId: id });
    } catch (err) {
      out.failed += 1;
      out.errors.push({ eventId: String(e._id), message: err.message });
    }
  }
  return out;
}

module.exports = { adapters, pushEvents };
