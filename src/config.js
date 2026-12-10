'use strict';

module.exports = {
  port: Number(process.env.PORT) || 3000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/crm',
  adminToken: process.env.ADMIN_TOKEN || '',
  // Set TRUST_PROXY (e.g. 1) when the app runs behind a load balancer, so rate limits see the real client IP.
  trustProxy: process.env.TRUST_PROXY ? (Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY) : false,
  // Base URL used when printing QR codes for open-for-inspection check-in.
  // Portal publishing (realestate.com.au or another partner endpoint). Off until enabled.
  portal: {
    enabled: process.env.PORTAL_PUBLISH_ENABLED === 'true',
    url: process.env.PORTAL_PUBLISH_URL || '', // may contain {id}, replaced by the listing id
    token: process.env.PORTAL_PUBLISH_TOKEN || '',
    method: process.env.PORTAL_PUBLISH_METHOD || 'PUT',
    timeoutMs: Number(process.env.PORTAL_PUBLISH_TIMEOUT_MS) || 10000,
  },
  // Calendar sync. Every provider is off until its *_CALENDAR_ENABLED flag is true and its credentials are set.
  // CALENDAR_TOKEN_KEY encrypts provider tokens and signs OAuth state. Use a long random value.
  calendar: {
    tokenKey: process.env.CALENDAR_TOKEN_KEY || '',
    google: {
      enabled: process.env.GOOGLE_CALENDAR_ENABLED === 'true',
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      redirectUri: process.env.GOOGLE_REDIRECT_URI || '',
      calendarId: process.env.GOOGLE_CALENDAR_ID || 'primary',
      timeoutMs: 10000,
    },
    outlook: {
      enabled: process.env.MS_CALENDAR_ENABLED === 'true',
      clientId: process.env.MS_CLIENT_ID || '',
      clientSecret: process.env.MS_CLIENT_SECRET || '',
      redirectUri: process.env.MS_REDIRECT_URI || '',
      tenantId: process.env.MS_TENANT_ID || 'common',
      timeoutMs: 10000,
    },
  },
  // Shared secret for the portal feed at /api/feeds/reaxml?token=...
  feedToken: process.env.FEED_TOKEN || '',
  publicBaseUrl: process.env.PUBLIC_BASE_URL || 'http://localhost:3000',
  // Default commission rates (fraction of the sale price or annual rent).
  defaultSaleCommissionRate: 0.025,
  defaultLeaseCommissionRate: 0.0833,
  // Split of the agency commission between roles. Missing roles are redistributed.
  commissionSplit: { listing: 50, selling: 30, manager: 20 },
};
