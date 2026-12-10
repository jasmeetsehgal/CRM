'use strict';

module.exports = {
  port: Number(process.env.PORT) || 3000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/crm',
  adminToken: process.env.ADMIN_TOKEN || '',
  // Base URL used when printing QR codes for open-for-inspection check-in.
  // Portal publishing (realestate.com.au or another partner endpoint). Off until enabled.
  portal: {
    enabled: process.env.PORTAL_PUBLISH_ENABLED === 'true',
    url: process.env.PORTAL_PUBLISH_URL || '', // may contain {id}, replaced by the listing id
    token: process.env.PORTAL_PUBLISH_TOKEN || '',
    method: process.env.PORTAL_PUBLISH_METHOD || 'PUT',
    timeoutMs: Number(process.env.PORTAL_PUBLISH_TIMEOUT_MS) || 10000,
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
