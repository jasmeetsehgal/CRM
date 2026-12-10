'use strict';

/**
 * Publishes one listing to a portal endpoint as REAXML.
 *
 * Nothing is sent unless PORTAL_PUBLISH_ENABLED=true and the endpoint is set. The endpoint, method and
 * token are all config, because the real partner feed (agency software or an approved REA feed) decides them.
 */

const { buildReaxml } = require('./reaxml');

class PortalError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

/**
 * @param {object} property   Lean property document.
 * @param {object} options
 * @param {object} options.config     { enabled, url, token, method, timeoutMs }. url may contain {id}.
 * @param {Function} [options.fetchImpl]  Defaults to global fetch. Tests pass a stub or a mock server.
 * @returns {Promise<{ externalId: string|null, status: number }>}
 */
async function publishListing(property, { config, fetchImpl = fetch }) {
  if (config && config.demo) {
    // Demo: a local mock listing. The id and link point at this site, not at realestate.com.au.
    const externalId = `DEMO-REA-${String(property._id).slice(-8).toUpperCase()}`;
    return { externalId, status: 200, url: `/demo/realestate.html?id=${encodeURIComponent(externalId)}`, demo: true };
  }
  if (!config || !config.enabled) {
    throw new PortalError('Portal publishing is not enabled. Set PORTAL_PUBLISH_ENABLED=true to turn it on.', 503);
  }
  if (!config.url || !config.token) {
    throw new PortalError('Portal publishing needs PORTAL_PUBLISH_URL and PORTAL_PUBLISH_TOKEN.', 503);
  }
  const url = config.url.replace('{id}', encodeURIComponent(String(property._id)));
  const res = await fetchImpl(url, {
    method: config.method || 'PUT',
    headers: { 'Content-Type': 'application/xml', Authorization: `Bearer ${config.token}` },
    body: buildReaxml([property]),
    signal: AbortSignal.timeout(config.timeoutMs || 10000),
  });
  const text = await res.text();
  if (!res.ok) throw new PortalError(`Portal responded ${res.status}: ${text.slice(0, 300)}`, 502);

  let externalId = res.headers.get('location') || null;
  try {
    const parsed = JSON.parse(text);
    if (parsed && parsed.id) externalId = String(parsed.id);
  } catch (_) {
    // Not JSON. Keep the Location header, if any.
  }
  return { externalId, status: res.status };
}

// What the staff screens show for realestate.com.au publishing. Makes no network call.
function portalStatus(portalConfig) {
  if (portalConfig.demo) {
    return { enabled: true, demo: true, configured: true, ready: true, message: 'DEMO. Publishing creates a local mock listing. Nothing is sent to realestate.com.au.' };
  }
  const configured = Boolean(portalConfig.url && portalConfig.token);
  let message = 'Off. Set PORTAL_PUBLISH_ENABLED=true to turn publishing on.';
  if (portalConfig.enabled && !configured) message = 'Not configured. Set PORTAL_PUBLISH_URL and PORTAL_PUBLISH_TOKEN.';
  if (portalConfig.enabled && configured) message = 'Ready. Publishing sends the listing to the configured partner endpoint.';
  return { enabled: Boolean(portalConfig.enabled), configured, ready: Boolean(portalConfig.enabled && configured), message };
}

module.exports = { publishListing, PortalError, portalStatus };
