// Shared helpers for the customer website. Loaded before listings.js and detail.js.
(function (root) {
  'use strict';
  const LABELS = { house: 'House', apartment: 'Apartment', townhouse: 'Townhouse', villa: 'Villa', terrace: 'Terrace', studio: 'Studio', land: 'Land' };
  const esc = (value) => String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const money = (n) => (typeof n === 'number' && Number.isFinite(n)
    ? new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 }).format(n) : '–');
  // Drops blank values so an empty filter or optional field is not sent to the API.
  function cleanParams(params) {
    const out = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || String(value).trim() === '') continue;
      out.set(key, String(value).trim());
    }
    return out;
  }
  // Sends an enquiry to the public API and returns { ok, message }.
  async function sendEnquiry(form, extra) {
    const data = Object.fromEntries(new FormData(form));
    Object.assign(data, extra || {});
    for (const key of Object.keys(data)) if (String(data[key]).trim() === '' && key !== 'message') delete data[key];
    const res = await fetch('/api/public/enquiries', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, message: body.message };
    const details = body.details ? Object.values(body.details).join('; ') : '';
    return { ok: false, message: details || body.error || 'Something went wrong. Please try again.' };
  }
  const api = { LABELS, esc, money, cleanParams, sendEnquiry };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Site = api;
})(typeof window !== 'undefined' ? window : globalThis);
