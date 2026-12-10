'use strict';

// Unit tests for the demo sandboxes (calendar and realestate.com.au), the 3D view field, and the demo pages.
// The demo code must never reach the network, so the tests make any fetch call fail.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createDemoAdapter } = require('../src/services/calendar-sync/demo');
const { adapters } = require('../src/services/calendar-sync');
const { publishListing, portalStatus } = require('../src/services/portal-publish');
const { validateProperty } = require('../src/services/validate');
const { createApp } = require('../src/app');

const noNetwork = async () => { throw new Error('network call attempted in demo mode'); };
const DEMO = path.join(__dirname, '..', 'public', 'demo');

function start() {
  return new Promise((resolve) => {
    const server = createApp().listen(0, '127.0.0.1', () => {
      resolve({ server, base: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

// ---- calendar sandbox ----

test('the demo calendar adapter points consent at the local demo page, with the state kept intact', () => {
  const a = createDemoAdapter('google');
  assert.equal(a.authorizeUrl('abc.def'), '/demo/oauth.html?provider=google&state=abc.def');
  assert.match(createDemoAdapter('outlook').authorizeUrl('x y&z'), /state=x%20y%26z$/);
});

test('the demo calendar adapter issues tokens and remote ids without any network call', async () => {
  const realFetch = global.fetch;
  global.fetch = noNetwork;
  try {
    const a = createDemoAdapter('outlook');
    const tokens = await a.exchangeCode('demo-code');
    assert.equal(tokens.accessToken, 'demo-outlook-access');
    assert.ok(tokens.expiresAt instanceof Date);
    assert.equal((await a.refresh('demo-outlook-refresh')).accessToken, 'demo-outlook-access');
    const id = await a.upsert({ _id: '6b19fd2e44e9260a2d10a77b' });
    assert.equal(id, 'demo-outlook-6b19fd2e44e9260a2d10a77b');
    assert.equal(await a.remove(id), undefined);
    await assert.rejects(() => a.exchangeCode(''), /Missing demo authorization code/);
  } finally {
    global.fetch = realFetch;
  }
});

test('demo mode builds only demo adapters, and real mode builds the real ones', () => {
  const demo = adapters({ demoMode: true, google: {}, outlook: {} });
  assert.equal(demo.google.demo, true);
  assert.equal(demo.outlook.demo, true);
  assert.equal(demo.google.isEnabled(), true);
  const real = adapters({ demoMode: false, google: { enabled: false }, outlook: { enabled: false } });
  assert.equal(real.google.demo, undefined);
  assert.equal(real.google.isEnabled(), false, 'real Google is off until configured');
});

// ---- realestate.com.au sandbox ----

test('demo publishing returns a demo listing id and a local link, and makes no request', async () => {
  const property = { _id: '6b19fd2e44e9260a2d10a77b' };
  const out = await publishListing(property, { config: { demo: true, enabled: false }, fetchImpl: noNetwork });
  assert.equal(out.externalId, 'DEMO-REA-2D10A77B');
  assert.match(out.externalId, /^DEMO-REA-[A-F0-9]{8}$/);
  assert.equal(out.url, `/demo/realestate.html?id=${out.externalId}`);
  assert.equal(out.demo, true);
});

test('demo publishing ignores the real switch and credentials', async () => {
  const out = await publishListing({ _id: '6b19fd2e44e9260a2d10a77c' }, { config: { demo: true, enabled: true, url: 'https://partner.example/{id}', token: 'real' }, fetchImpl: noNetwork });
  assert.equal(out.demo, true);
});

test('with demo off and publishing off, the real adapter still refuses to send', async () => {
  await assert.rejects(
    () => publishListing({ _id: '6b19fd2e44e9260a2d10a77b' }, { config: { demo: false, enabled: false }, fetchImpl: noNetwork }),
    /not enabled/,
  );
});

test('portal status in demo mode says it is a demo, and is ready', () => {
  const s = portalStatus({ demo: true, enabled: false, url: '', token: '' });
  assert.equal(s.demo, true);
  assert.equal(s.ready, true);
  assert.match(s.message, /^DEMO\./);
  assert.match(s.message, /Nothing is sent to realestate\.com\.au/);
});

// ---- 3D view field ----

const base = { address: '1 Test St', suburb: 'Pyrmont', postcode: '2009', listingType: 'sale', propertyType: 'apartment', price: 1000000 };

test('a 3D view can be an https tour link or a /demo/ sample', () => {
  for (const virtualTourUrl of ['https://my.matterport.com/show/?m=abc', '/demo/panorama.html', '']) {
    assert.deepEqual(validateProperty({ ...base, virtualTourUrl }), {}, virtualTourUrl);
  }
});

test('a 3D view cannot be a script, plain http, a path traversal, or a URL with spaces', () => {
  for (const virtualTourUrl of ['javascript:alert(1)', 'http://tour.example/x', '/demo/../secret', 'https://tour.example/a b', 'data:text/html,hi', 42]) {
    assert.ok(validateProperty({ ...base, virtualTourUrl }).virtualTourUrl, String(virtualTourUrl));
  }
});

test('the property update form accepts clearing the 3D view with an empty value', () => {
  assert.deepEqual(validateProperty({ virtualTourUrl: '' }, { partial: true }), {});
});

// ---- pages and headers ----

test('the demo pages exist and say they are demonstrations', () => {
  for (const file of ['oauth.html', 'realestate.html', 'panorama.html']) {
    assert.match(fs.readFileSync(path.join(DEMO, file), 'utf8'), /DEMO/, file);
  }
  assert.match(fs.readFileSync(path.join(DEMO, 'panorama-scene.svg'), 'utf8'), /NOT A REAL SCAN/);
});

test('demo pages are served and the security policy allows 3D view frames from https hosts', async () => {
  const { server, base: url } = await start();
  try {
    for (const p of ['/demo/oauth.html', '/demo/realestate.html', '/demo/panorama.html', '/demo/panorama-scene.svg']) {
      assert.equal((await fetch(url + p)).status, 200, p);
    }
    const csp = (await fetch(`${url}/staff/`)).headers.get('content-security-policy');
    assert.match(csp, /frame-src 'self' https:/);
  } finally {
    server.close();
  }
});

test('the staff screens label every demo part as DEMO', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'staff', 'app.js'), 'utf8');
  assert.match(js, /DEMO MODE/);
  assert.match(js, /Connected \(demo\)/);
  assert.match(js, /Live on realestate\.com\.au\$\{state\.portalDemo \? ' \(demo\)' : ''\}/);
  assert.match(js, /Use demo 360 sample/);
});
