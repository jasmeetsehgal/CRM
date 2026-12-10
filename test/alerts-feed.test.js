'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { renderMatchAlert, formatPrice } = require('../src/services/alerts');
const { buildReaxml, isFeedable, esc } = require('../src/services/reaxml');

const property = {
  _id: 'p1', address: '10 Crown St', suburb: 'Surry Hills', postcode: '2010', state: 'NSW',
  listingType: 'sale', propertyType: 'apartment', price: 1000000, bedrooms: 2, bathrooms: 1, parking: 1,
  status: 'active', isPublic: true, features: ['Balcony & view'], images: ['https://img.example.com/a.jpg?x=1&y=2'],
};

test('match alert names the buyer, the score and the address', () => {
  const { subject, body } = renderMatchAlert({ buyer: { name: 'Priya' }, property, score: 90, reasons: ['Wanted suburb', 'Pre-approved'] });
  assert.match(subject, /10 Crown St, Surry Hills/);
  assert.match(body, /^Hi Priya,/);
  assert.match(body, /match score 90\/100/);
  assert.match(body, /Why it matches: Wanted suburb; Pre-approved\./);
  assert.match(body, /\$1,000,000/);
});

test('lease alerts show the price as a yearly rent', () => {
  const { body } = renderMatchAlert({ buyer: { name: 'Em' }, property: { ...property, listingType: 'lease', price: 900 }, score: 70, reasons: [] });
  assert.match(body, /\$900 per year/);
  assert.doesNotMatch(body, /Why it matches/);
});

test('money formatting uses Australian separators', () => {
  assert.equal(formatPrice(1234567.4), '$1,234,567');
});

test('feed includes only live public listings', () => {
  assert.equal(isFeedable({ status: 'active', isPublic: true }), true);
  assert.equal(isFeedable({ status: 'under_offer', isPublic: true }), true);
  assert.equal(isFeedable({ status: 'sold', isPublic: true }), false);
  assert.equal(isFeedable({ status: 'active', isPublic: false }), false);
});

test('REAXML output routes houses to residential and land to land, and counts listings', () => {
  const land = { ...property, _id: 'p2', propertyType: 'land', landArea: 450 };
  const sold = { ...property, _id: 'p3', status: 'sold' };
  const xml = buildReaxml([property, land, sold], new Date('2026-12-10T00:00:00Z'));
  assert.match(xml, /<propertyList generatedAt="2026-12-10T00:00:00.000Z" count="2">/);
  assert.equal((xml.match(/<residential>/g) || []).length, 1);
  assert.equal((xml.match(/<land>/g) || []).length, 1);
  assert.doesNotMatch(xml, /p3/);
  assert.match(xml, /<landArea unitOfMeasurement="squaremeters">450<\/landArea>/);
});

test('REAXML escapes text and attribute values', () => {
  const xml = buildReaxml([property]);
  assert.match(xml, /<feature>Balcony &amp; view<\/feature>/);
  assert.match(xml, /<img url="https:\/\/img\.example\.com\/a\.jpg\?x=1&amp;y=2"\/>/);
  assert.equal(esc('<a href="x">\'&\''), '&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;');
});

test('an empty feed is still a valid document', () => {
  const xml = buildReaxml([]);
  assert.match(xml, /<propertyList[^>]*count="0">/);
  assert.match(xml, /<\/propertyList>/);
});
