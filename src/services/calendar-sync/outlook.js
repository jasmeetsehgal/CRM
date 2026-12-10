'use strict';

/**
 * Outlook adapter, Microsoft identity platform (OAuth 2.0) and Microsoft Graph /me/events.
 * Off unless MS_CALENDAR_ENABLED=true. Needs MS_CLIENT_ID, MS_CLIENT_SECRET, MS_REDIRECT_URI, and MS_TENANT_ID
 * (defaults to "common") from an Azure app registration with the Calendars.ReadWrite permission.
 */

const { SyncError } = require('./google');

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'Calendars.ReadWrite offline_access';

function createOutlookAdapter(cfg) {
  const tenant = cfg.tenantId || 'common';
  const authUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`;
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
  const timeout = () => AbortSignal.timeout(cfg.timeoutMs || 10000);

  async function call(fetchImpl, url, opts) {
    const res = await fetchImpl(url, { ...opts, signal: timeout() });
    if (res.status === 204) return null;
    const text = await res.text();
    if (!res.ok) throw new SyncError(`Microsoft responded ${res.status}: ${text.slice(0, 300)}`, res.status);
    return text ? JSON.parse(text) : null;
  }

  async function tokenRequest(fetchImpl, params) {
    const body = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: SCOPE, ...params });
    const data = await call(fetchImpl, tokenUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
    });
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || null,
      expiresAt: new Date(Date.now() + (data.expires_in || 3600) * 1000),
    };
  }

  return {
    provider: 'outlook',
    isEnabled: () => Boolean(cfg.enabled && cfg.clientId && cfg.clientSecret && cfg.redirectUri),

    authorizeUrl(state) {
      const q = new URLSearchParams({
        client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: 'code', scope: SCOPE,
        response_mode: 'query', state,
      });
      return `${authUrl}?${q}`;
    },

    exchangeCode(code, { fetchImpl = fetch } = {}) {
      return tokenRequest(fetchImpl, { code, grant_type: 'authorization_code', redirect_uri: cfg.redirectUri });
    },

    refresh(refreshToken, { fetchImpl = fetch } = {}) {
      return tokenRequest(fetchImpl, { refresh_token: refreshToken, grant_type: 'refresh_token' });
    },

    async upsert(event, { accessToken, remoteId, fetchImpl = fetch }) {
      const body = JSON.stringify({
        subject: event.title,
        body: { contentType: 'text', content: event.notes || '' },
        location: event.location ? { displayName: event.location } : undefined,
        start: { dateTime: new Date(event.startsAt).toISOString().slice(0, 19), timeZone: 'UTC' },
        end: { dateTime: new Date(event.endsAt).toISOString().slice(0, 19), timeZone: 'UTC' },
        transactionId: event.uid,
      });
      const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
      if (remoteId) {
        const data = await call(fetchImpl, `${GRAPH}/me/events/${encodeURIComponent(remoteId)}`, { method: 'PATCH', headers, body });
        return data.id;
      }
      const data = await call(fetchImpl, `${GRAPH}/me/events`, { method: 'POST', headers, body });
      return data.id;
    },

    async remove(remoteId, { accessToken, fetchImpl = fetch }) {
      try {
        await call(fetchImpl, `${GRAPH}/me/events/${encodeURIComponent(remoteId)}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` },
        });
      } catch (err) {
        if (err.status !== 404) throw err;
      }
    },
  };
}

module.exports = { createOutlookAdapter };
