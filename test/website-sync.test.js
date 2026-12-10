'use strict';

// Unit tests for the customer website, the realestate.com.au status, the bathrooms filter,
// and the calendar sync and publish controls on the staff screens.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../src/app');
const { portalStatus } = require('../src/services/portal-publish');
const { propertyFilter } = require('../src/routes/helpers');
const Site = require('../public/website/site.js');

const WEB = path.join(__dirname, '..', 'public', 'website');
const STAFF = path.join(__dirname, '..', 'public', 'staff');
const read = (file) => fs.readFileSync(file, 'utf8');

// Resolves once the server is listening, so the port is known.
function start() {
  return new Promise((resolve) => {
    const server = createApp().listen(0, '127.0.0.1', () => {
      resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

// ---- realestate.com.au status: never sends anything ----

test('portal status is Off by default, and not ready', () => {
  const s = portalStatus({ enabled: false, url: '', token: '' });
  assert.equal(s.ready, false);
  assert.equal(s.enabled, false);
  assert.match(s.message, /^Off\./);
});

test('portal status is Not configured when switched on without credentials', () => {
  const s = portalStatus({ enabled: true, url: '', token: 'abc' });
  assert.equal(s.ready, false);
  assert.equal(s.configured, false);
  assert.match(s.message, /^Not configured/);
});

test('portal status is Ready only when switched on and fully configured', () => {
  const s = portalStatus({ enabled: true, url: 'https://partner.example/listings/{id}', token: 'abc' });
  assert.equal(s.ready, true);
  assert.equal(s.configured, true);
  assert.match(s.message, /^Ready/);
});

test('a token without the switch on still reports Off, not Ready', () => {
  const s = portalStatus({ enabled: false, url: 'https://partner.example', token: 'abc' });
  assert.equal(s.ready, false);
  assert.match(s.message, /^Off\./);
});

// ---- bathrooms filter on the shared property filter ----

test('the property filter accepts a minimum number of bathrooms', () => {
  assert.deepEqual(propertyFilter({ bathrooms: '2' }), { bathrooms: { $gte: 2 } });
  assert.deepEqual(propertyFilter({ bathrooms: '' }), {});
});

test('the property filter combines bedrooms, bathrooms and price', () => {
  const f = propertyFilter({ bedrooms: '3', bathrooms: '2', minPrice: '500000', maxPrice: '900000' });
  assert.deepEqual(f.bedrooms, { $gte: 3 });
  assert.deepEqual(f.bathrooms, { $gte: 2 });
  assert.deepEqual(f.price, { $gte: 500000, $lte: 900000 });
});

// ---- customer website helpers ----

test('site helpers escape HTML and format money', () => {
  assert.equal(Site.esc('<b>"Harbour" & co</b>'), '&lt;b&gt;&quot;Harbour&quot; &amp; co&lt;/b&gt;');
  assert.equal(Site.money(1450000), '$1,450,000');
  assert.equal(Site.money(null), '–');
  assert.equal(Site.LABELS.apartment, 'Apartment');
});

test('cleanParams drops blank values and trims the rest', () => {
  const out = Site.cleanParams({ suburb: '  Pyrmont ', minPrice: '', bedrooms: 0, bathrooms: undefined, page: 1 });
  assert.equal(out.toString(), 'suburb=Pyrmont&bedrooms=0&page=1');
});

// ---- served pages ----

test('the customer website has every filter the brief asks for', () => {
  const html = read(path.join(WEB, 'index.html'));
  for (const name of ['suburb', 'listingType', 'propertyType', 'minPrice', 'maxPrice', 'bedrooms', 'bathrooms']) {
    assert.match(html, new RegExp(`name="${name}"`), `missing filter ${name}`);
  }
  assert.match(html, /id="enquiry"/, 'missing enquiry form');
  assert.match(html, /site\.css/);
});

test('the website uses the yellow and light blue theme with navy text', () => {
  const css = read(path.join(WEB, 'site.css'));
  assert.match(css, /--yellow: #FFD60A/);
  assert.match(css, /--sky: #8FD3F4/);
  assert.match(css, /--ink: #0E2A3A/);
});

test('the website keeps no agent key and no inline event handlers', () => {
  for (const file of ['index.html', 'property.html', 'site.js', 'listings.js', 'detail.js']) {
    const text = read(path.join(WEB, file));
    assert.doesNotMatch(text, /localStorage|Authorization|crmAgentKey/, file);
    assert.doesNotMatch(text, /\sonclick=/, file);
  }
});

test('the property page reads its id from the URL and checks it before fetching', () => {
  const js = read(path.join(WEB, 'detail.js'));
  assert.match(js, /\/\^\[a-f\\d\]\{24\}\$\/i\.test\(id\)/);
  assert.match(js, /\/api\/public\/properties\/\$\{encodeURIComponent\(id\)\}/);
});

test('staff screens offer website and realestate.com.au controls and the calendar sync panel', () => {
  const js = read(path.join(STAFF, 'app.js'));
  for (const action of ['website-toggle', 'portal-publish', 'sync-connect', 'sync-disconnect', 'sync-now', 'feed-create', 'copy-link']) {
    assert.match(js, new RegExp(`data-action="${action}"|'${action}'`), `missing ${action}`);
  }
  assert.match(js, /Show on website/);
  assert.match(js, /Publish to realestate\.com\.au/);
  assert.match(js, /Not configured on this server/);
  assert.match(js, /c\.enabled \? '' : ' disabled'/, 'Connect must be disabled when not configured');
});

test('the calendar feed link is shown as a read-only field', () => {
  const js = read(path.join(STAFF, 'app.js'));
  assert.match(js, /<input id="feedUrl" readonly/);
});

test('the website and its routes are served', async () => {
  const { server, base } = await start();
  try {
    const home = await fetch(`${base}/website/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Sydney Homes/);
    const detail = await fetch(`${base}/website/property.html?id=6b19fd2e44e9260a2d10a77b`);
    assert.equal(detail.status, 200);
    assert.match(await detail.text(), /detail\.js/);
    assert.equal((await fetch(`${base}/website/site.css`)).status, 200);
  } finally {
    server.close();
  }
});

test('the portal status route requires a signed-in agent', async () => {
  const { server, base } = await start();
  try {
    assert.equal((await fetch(`${base}/api/properties/portal/status`)).status, 401);
  } finally {
    server.close();
  }
});
