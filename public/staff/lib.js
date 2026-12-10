/*
 * Pure helpers for the staff screens. No DOM access here, so the Node unit tests
 * can load this file directly. The browser loads it as a plain <script>.
 */
(function (root) {
  'use strict';

  // Every API call the staff screens make. test/staff-ui.test.js checks each one is a real route.
  const ENDPOINTS = {
    login: { method: 'POST', path: '/api/auth/login' },
    me: { method: 'GET', path: '/api/agents/me' },
    commissions: { method: 'GET', path: '/api/agents/:id/commissions' },
    alerts: { method: 'GET', path: '/api/calendar/alerts' },
    calendarEvents: { method: 'GET', path: '/api/calendar/events' },
    calendarCreate: { method: 'POST', path: '/api/calendar/events' },
    calendarCancel: { method: 'POST', path: '/api/calendar/events/:id/cancel' },
    properties: { method: 'GET', path: '/api/properties' },
    propertyCreate: { method: 'POST', path: '/api/properties' },
    propertyMatches: { method: 'GET', path: '/api/properties/:id/matches' },
    leads: { method: 'GET', path: '/api/leads' },
    leadUpdate: { method: 'PATCH', path: '/api/leads/:id' },
    buyers: { method: 'GET', path: '/api/buyers' },
    buyerCreate: { method: 'POST', path: '/api/buyers' },
    buyerMatches: { method: 'GET', path: '/api/buyers/:id/matches' },
    inspections: { method: 'GET', path: '/api/inspections' },
    inspectionCreate: { method: 'POST', path: '/api/inspections' },
    dealCreate: { method: 'POST', path: '/api/deals' },
    calendarConnections: { method: 'GET', path: '/api/calendar/connections' },
    calendarConnect: { method: 'GET', path: '/api/calendar/connections/:provider/start' },
    calendarDisconnect: { method: 'DELETE', path: '/api/calendar/connections/:provider' },
    calendarSync: { method: 'POST', path: '/api/calendar/sync' },
    feedToken: { method: 'POST', path: '/api/calendar/feed-token' },
    portalStatus: { method: 'GET', path: '/api/properties/portal/status' },
    propertyUpdate: { method: 'PATCH', path: '/api/properties/:id' },
    portalPublish: { method: 'POST', path: '/api/properties/:id/publish' },
  };

  // Sidebar sections, in order. The first one is the default screen.
  const SECTIONS = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'properties', label: 'Properties' },
    { id: 'leads', label: 'Leads' },
    { id: 'buyers', label: 'Buyers' },
    { id: 'inspections', label: 'Inspections' },
    { id: 'commissions', label: 'Commissions' },
    { id: 'calendar', label: 'Calendar' },
  ];

  const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'closed'];
  const PROPERTY_STATUSES = ['active', 'under_offer', 'sold', 'leased', 'withdrawn'];
  const PROPERTY_TYPES = ['house', 'apartment', 'townhouse', 'villa', 'land', 'terrace', 'studio'];
  const CALENDAR_KINDS = ['appointment', 'follow_up'];

  function esc(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function money(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '–';
    return new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 }).format(n);
  }

  function when(value) {
    if (!value) return '–';
    return new Date(value).toLocaleString('en-AU', { timeZone: 'Australia/Sydney', dateStyle: 'medium', timeStyle: 'short' });
  }

  // Drops empty values, so an empty filter box does not become a query parameter.
  function buildQuery(params) {
    const out = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) {
      if (value === undefined || value === null || String(value).trim() === '') continue;
      out.set(key, String(value).trim());
    }
    const text = out.toString();
    return text ? `?${text}` : '';
  }

  // Fills :id style placeholders in an endpoint path.
  function fillPath(path, params) {
    return path.replace(/:(\w+)/g, (_, key) => {
      if (!params || params[key] === undefined) throw new Error(`Missing path parameter ${key}`);
      return encodeURIComponent(params[key]);
    });
  }

  // Turns a local datetime-local value ("2026-12-12T10:00") into an ISO string, or '' when empty.
  function toIso(localValue) {
    if (!localValue) return '';
    const d = new Date(localValue);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }

  // Splits "Pyrmont, Ultimo" into ["Pyrmont", "Ultimo"].
  function splitList(text) {
    return String(text || '').split(',').map((s) => s.trim()).filter(Boolean);
  }

  // Reads the message from an API error body, including field-level details when present.
  function errorMessage(body, fallback) {
    if (!body) return fallback;
    const details = body.details && typeof body.details === 'object'
      ? Object.entries(body.details).map(([k, v]) => `${k}: ${v}`).join('; ')
      : '';
    return details ? `${body.error}. ${details}` : (body.error || fallback);
  }

  const api = {
    ENDPOINTS, SECTIONS, LEAD_STATUSES, PROPERTY_STATUSES, PROPERTY_TYPES, CALENDAR_KINDS,
    esc, money, when, buildQuery, fillPath, toIso, splitList, errorMessage,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StaffLib = api;
})(typeof window !== 'undefined' ? window : globalThis);
