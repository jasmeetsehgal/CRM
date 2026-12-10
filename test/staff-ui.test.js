'use strict';

// Tests for the staff screens in public/staff/: helper functions, the pages being served,
// and every API call the screens make reaching a real route. No database is needed:
// unauthenticated calls stop at requireAgent (401) before any query runs.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../src/app');
const L = require('../public/staff/lib.js');

const STAFF_DIR = path.join(__dirname, '..', 'public', 'staff');
const appJs = fs.readFileSync(path.join(STAFF_DIR, 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(STAFF_DIR, 'index.html'), 'utf8');

test('buildQuery drops blank values and keeps zero', () => {
  assert.equal(L.buildQuery({ status: '', q: '  ', suburb: 'Pyrmont', limit: 0 }), '?suburb=Pyrmont&limit=0');
  assert.equal(L.buildQuery({ status: '' }), '');
  assert.equal(L.buildQuery(undefined), '');
});

test('fillPath replaces placeholders and encodes them', () => {
  assert.equal(L.fillPath('/api/leads/:id', { id: '6b19fd2e44e9260a2d10a77b' }), '/api/leads/6b19fd2e44e9260a2d10a77b');
  assert.equal(L.fillPath('/api/x/:id', { id: 'a/b' }), '/api/x/a%2Fb');
  assert.throws(() => L.fillPath('/api/x/:id', {}), /Missing path parameter id/);
});

test('money formats Australian dollars and hides missing values', () => {
  assert.equal(L.money(1785000), '$1,785,000');
  assert.equal(L.money(undefined), '–');
});

test('esc escapes HTML so stored text cannot inject markup', () => {
  assert.equal(L.esc('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.equal(L.esc(null), '');
});

test('toIso turns a local datetime into an ISO string and blank into empty', () => {
  assert.equal(L.toIso(''), '');
  assert.equal(L.toIso('not a date'), '');
  assert.match(L.toIso('2026-12-12T10:00'), /^2026-12-1[12]T\d\d:00:00\.000Z$/);
});

test('splitList trims and drops empty entries', () => {
  assert.deepEqual(L.splitList(' Pyrmont, ,Ultimo ,'), ['Pyrmont', 'Ultimo']);
  assert.deepEqual(L.splitList(''), []);
});

test('errorMessage includes field details from a validation error', () => {
  assert.equal(
    L.errorMessage({ error: 'Validation failed', details: { phone: 'invalid phone number' } }, 'fallback'),
    'Validation failed. phone: invalid phone number',
  );
  assert.equal(L.errorMessage({}, 'fallback'), 'fallback');
});

test('every sidebar section has a view in app.js, with unique ids', () => {
  const ids = L.SECTIONS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.match(appJs, new RegExp(`async ${id}\\(\\)`), `no view for section ${id}`);
  }
});

test('the staff page has sign-in, navigation and both scripts', () => {
  assert.match(indexHtml, /id="signinForm"/);
  assert.match(indexHtml, /id="nav"/);
  assert.match(indexHtml, /src="lib\.js"/);
  assert.match(indexHtml, /src="app\.js"/);
  assert.match(indexHtml, /--yellow: #FFD60A/, 'theme colours are missing');
});

test('staff pages and scripts are served', async () => {
  const app = createApp();
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(`${base}/staff/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /CRM staff/);
    const lib = await fetch(`${base}/staff/lib.js`);
    assert.equal(lib.status, 200);
    assert.match(await lib.text(), /StaffLib/);
    assert.equal((await fetch(`${base}/staff/app.js`)).status, 200);
  } finally {
    server.close();
  }
});

test('every endpoint the staff screens call is a real route', async () => {
  const app = createApp();
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const id = '6b19fd2e44e9260a2d10a77b';
  try {
    for (const [name, def] of Object.entries(L.ENDPOINTS)) {
      const url = base + L.fillPath(def.path, { id, provider: 'google' });
      const res = await fetch(url, { method: def.method, headers: { 'Content-Type': 'application/json' }, body: def.method === 'GET' ? undefined : '{}' });
      // 404 means the route is missing. 400 or 401 means it exists and rejected the call before touching the database.
      assert.notEqual(res.status, 404, `${name} (${def.method} ${def.path}) is not a route`);
      assert.ok([400, 401].includes(res.status), `${name} returned ${res.status}`);
    }
  } finally {
    server.close();
  }
});
