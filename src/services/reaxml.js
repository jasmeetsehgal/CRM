'use strict';

/**
 * REAXML-style property feed for portals. The element layout follows the common REAXML shape
 * (propertyList, residential, land). It has NOT been checked against the current REAXML spec or
 * any portal's validator, so treat it as a draft until that check is done.
 */

const LIVE_STATUSES = ['active', 'under_offer'];
const LAND_TYPES = ['land'];

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

/** Only public listings that are still live go in the feed. */
function isFeedable(p) {
  return p.isPublic !== false && LIVE_STATUSES.includes(p.status);
}

function listingXml(p) {
  const tag = LAND_TYPES.includes(p.propertyType) ? 'land' : 'residential';
  const lines = [
    `    <${tag}>`,
    `      <uniqueID>${esc(p._id)}</uniqueID>`,
    `      <listingType>${p.listingType === 'lease' ? 'Lease' : 'Sale'}</listingType>`,
    `      <propertyType>${esc(p.propertyType)}</propertyType>`,
    `      <address>`,
    `        <street>${esc(p.address)}</street>`,
    `        <suburb>${esc(p.suburb)}</suburb>`,
    `        <state>${esc(p.state || 'NSW')}</state>`,
    `        <postcode>${esc(p.postcode)}</postcode>`,
    `      </address>`,
    `      <price display="yes">${esc(p.price)}</price>`,
    `      <status>${esc(p.status)}</status>`,
  ];
  if (tag === 'residential') {
    lines.push(
      `      <bedrooms>${esc(p.bedrooms || 0)}</bedrooms>`,
      `      <bathrooms>${esc(p.bathrooms || 0)}</bathrooms>`,
      `      <carspaces>${esc(p.parking || 0)}</carspaces>`,
    );
  }
  if (p.landArea) lines.push(`      <landArea unitOfMeasurement="squaremeters">${esc(p.landArea)}</landArea>`);
  if (p.floorArea) lines.push(`      <floorArea unitOfMeasurement="squaremeters">${esc(p.floorArea)}</floorArea>`);
  if (p.description) lines.push(`      <description>${esc(p.description)}</description>`);
  if (p.features && p.features.length) {
    lines.push('      <features>', ...p.features.map((f) => `        <feature>${esc(f)}</feature>`), '      </features>');
  }
  if (p.images && p.images.length) {
    lines.push('      <images>', ...p.images.map((u) => `        <img url="${esc(u)}"/>`), '      </images>');
  }
  lines.push(`    </${tag}>`);
  return lines.join('\n');
}

/** @returns {string} XML document. Non-feedable listings are skipped. */
function buildReaxml(properties, generatedAt = new Date()) {
  const items = properties.filter(isFeedable).map(listingXml);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<propertyList generatedAt="${esc(generatedAt.toISOString())}" count="${items.length}">`,
    ...items,
    '</propertyList>',
    '',
  ].join('\n');
}

module.exports = { buildReaxml, isFeedable, esc };
