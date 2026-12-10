'use strict';

/**
 * Google Calendar adapter (OAuth 2.0 + Calendar API v3). Off unless GOOGLE_CALENDAR_ENABLED=true.
 * Needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI from a Google Cloud OAuth client.
 */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/calendar/v3';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';

class SyncError extends Error {
  // status is the HTTP status from the provider (or 502 for a local problem).
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

function createGoogleAdapter(cfg) {
  const timeout = () => AbortSignal.timeout(cfg.timeoutMs || 10000);
  const calendarPath = () => `${API}/calendars/${encodeURIComponent(cfg.calendarId || 'primary')}/events`;

  async function call(fetchImpl, url, opts) {
    const res = await fetchImpl(url, { ...opts, signal: timeout() });
    if (res.status === 204) return null;
    const text = await res.text();
    if (!res.ok) throw new SyncError(`Google responded ${res.status}: ${text.slice(0, 300)}`, res.status);
    return text ? JSON.parse(text) : null;
  }

  async function tokenRequest(fetchImpl, params) {
    const body = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...params });
    const data = await call(fetchImpl, TOKEN_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
    });
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || null,
      expiresAt: new Date(Date.now() + (data.expires_in || 3600) * 1000),
    };
  }

  return {
    provider: 'google',
    isEnabled: () => Boolean(cfg.enabled && cfg.clientId && cfg.clientSecret && cfg.redirectUri),

    authorizeUrl(state) {
      const q = new URLSearchParams({
        client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: 'code', scope: SCOPE,
        access_type: 'offline', prompt: 'consent', state,
      });
      return `${AUTH_URL}?${q}`;
    },

    exchangeCode(code, { fetchImpl = fetch } = {}) {
      return tokenRequest(fetchImpl, { code, grant_type: 'authorization_code', redirect_uri: cfg.redirectUri });
    },

    refresh(refreshToken, { fetchImpl = fetch } = {}) {
      return tokenRequest(fetchImpl, { refresh_token: refreshToken, grant_type: 'refresh_token' });
    },

    /** Creates the event, or updates it when remoteId is set. Returns the remote id. */
    async upsert(event, { accessToken, remoteId, fetchImpl = fetch }) {
      const body = JSON.stringify({
        summary: event.title,
        location: event.location || undefined,
        description: event.notes || undefined,
        start: { dateTime: new Date(event.startsAt).toISOString(), timeZone: 'UTC' },
        end: { dateTime: new Date(event.endsAt).toISOString(), timeZone: 'UTC' },
        extendedProperties: { private: { crmUid: event.uid } },
      });
      const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
      if (remoteId) {
        const data = await call(fetchImpl, `${calendarPath()}/${encodeURIComponent(remoteId)}`, { method: 'PATCH', headers, body });
        return data.id;
      }
      const data = await call(fetchImpl, calendarPath(), { method: 'POST', headers, body });
      return data.id;
    },

    /** Deletes the remote event. A 404 or 410 means it is already gone, so it counts as done. */
    async remove(remoteId, { accessToken, fetchImpl = fetch }) {
      try {
        await call(fetchImpl, `${calendarPath()}/${encodeURIComponent(remoteId)}`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` },
        });
      } catch (err) {
        if (err.status !== 404 && err.status !== 410) throw err;
      }
    },
  };
}

module.exports = { createGoogleAdapter, SyncError };
