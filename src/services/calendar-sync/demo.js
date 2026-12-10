'use strict';

/**
 * DEMO sandbox adapters for Google and Outlook. Used only when CALENDAR_DEMO_MODE=true.
 * They run the same OAuth, connection and sync code paths as the real adapters, but nothing is sent to
 * Google or Microsoft. Consent goes to a local page (/demo/oauth.html) and events "land" in a local record.
 * The staff screens label everything from this adapter as DEMO.
 */

function createDemoAdapter(provider) {
  const label = provider === 'google' ? 'Google' : 'Outlook';
  return {
    provider,
    demo: true,
    isEnabled: () => true,
    authorizeUrl: (state) => `/demo/oauth.html?provider=${encodeURIComponent(provider)}&state=${encodeURIComponent(state)}`,
    exchangeCode: async (code) => {
      if (!code) throw new Error('Missing demo authorization code');
      return { accessToken: `demo-${provider}-access`, refreshToken: `demo-${provider}-refresh`, expiresAt: new Date(Date.now() + 3600e3) };
    },
    refresh: async () => ({ accessToken: `demo-${provider}-access`, refreshToken: `demo-${provider}-refresh`, expiresAt: new Date(Date.now() + 3600e3) }),
    // Returns a fake remote id. Stored on the CRM event so the screens can show it is synced (demo).
    upsert: async (event) => `demo-${provider}-${String(event._id)}`,
    remove: async () => {},
    label: `${label} (demo)`,
  };
}

module.exports = { createDemoAdapter };
