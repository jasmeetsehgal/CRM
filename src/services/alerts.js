'use strict';

/** Pure text rendering for buyer match alerts. Sending is handled elsewhere (see models MatchAlert). */

function formatPrice(n) {
  return `$${Math.round(Number(n) || 0).toLocaleString('en-AU')}`;
}

function renderMatchAlert({ buyer, property, score, reasons = [] }) {
  const priceLine = property.listingType === 'lease'
    ? `${formatPrice(property.price)} per year`
    : formatPrice(property.price);
  const subject = `New property match: ${property.address}, ${property.suburb}`;
  const body = [
    `Hi ${buyer.name},`,
    '',
    `A property may suit what you are looking for (match score ${score}/100):`,
    '',
    `${property.address}, ${property.suburb} ${property.postcode}`,
    `${property.bedrooms || 0} bed, ${property.bathrooms || 0} bath, ${property.parking || 0} car`,
    priceLine,
    '',
    reasons.length ? `Why it matches: ${reasons.join('; ')}.` : '',
    '',
    'Reply to this email if you would like to arrange an inspection.',
  ].filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n');
  return { subject, body };
}

module.exports = { renderMatchAlert, formatPrice };
