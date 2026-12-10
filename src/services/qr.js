'use strict';

const QRCode = require('qrcode');

/** The public check-in page for a listing. The page reads `listing` from the query string. */
function checkinUrl(baseUrl, propertyId) {
  return `${String(baseUrl).replace(/\/+$/, '')}/checkin.html?listing=${encodeURIComponent(propertyId)}`;
}

/** Returns an SVG QR code string for the given URL. */
function qrSvg(url) {
  return QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
}

module.exports = { checkinUrl, qrSvg };
