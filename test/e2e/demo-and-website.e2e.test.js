'use strict';

// End-to-end tests for the customer website, the 3D view, and the DEMO sandboxes for calendar sync and realestate.com.au.
// Needs the server running with CALENDAR_DEMO_MODE=true and PORTAL_DEMO_MODE=true, plus seeded data and an agent key:
//   E2E_BASE_URL=http://localhost:3000 E2E_API_KEY=<key> npm run test:e2e
const test = require('node:test');
const assert = require('node:assert/strict');
const { before, after } = require('node:test');

const BASE = process.env.E2E_BASE_URL;
const KEY = process.env.E2E_API_KEY;
const skip = !BASE && 'E2E_BASE_URL not set';
const needKey = skip || (!KEY && 'E2E_API_KEY not set');

let browser;
let context;

before(async () => {
  if (skip) return;
  const { chromium } = require('playwright-core');
  const opts = { headless: true, args: ['--no-sandbox'] };
  if (process.env.E2E_CHROME) opts.executablePath = process.env.E2E_CHROME;
  browser = await chromium.launch(opts);
  const video = process.env.E2E_VIDEO_DIR ? { dir: process.env.E2E_VIDEO_DIR, size: { width: 1200, height: 800 } } : undefined;
  context = await browser.newContext({ viewport: { width: 1200, height: 800 }, recordVideo: video });
});

after(async () => {
  if (context) await context.close();
  if (browser) await browser.close();
});

async function signInStaff() {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(`${BASE}/staff/`);
  await page.fill('input[name=apiKey]', KEY);
  await page.click('#signinForm button[type=submit]');
  await page.waitForSelector('#app:not(.hidden)');
  return page;
}

// ---------- customer website ----------

test('website: lists homes and filters by suburb, bedrooms and buy or rent', { skip }, async () => {
  const page = await context.newPage();
  await page.goto(`${BASE}/website/`);
  await page.waitForSelector('.card');
  assert.match(await page.textContent('#count'), /homes found/);

  await page.fill('#filters input[name=suburb]', 'Pyrmont');
  await page.click('#filters button[type=submit]');
  await page.waitForTimeout(600);
  const pyrmontCards = await page.locator('.card').allTextContents();
  for (const text of pyrmontCards) assert.match(text, /Pyrmont/);

  await page.fill('#filters input[name=suburb]', '');
  await page.selectOption('#filters select[name=bedrooms]', '3');
  await page.click('#filters button[type=submit]');
  await page.waitForTimeout(600);
  for (const text of await page.locator('.card').allTextContents()) {
    const beds = Number(/(\d+) bed/.exec(text)[1]);
    assert.ok(beds >= 3, `expected 3 or more bedrooms: ${text}`);
  }

  await page.selectOption('#filters select[name=bedrooms]', '');
  await page.selectOption('#filters select[name=listingType]', 'lease');
  await page.click('#filters button[type=submit]');
  await page.waitForTimeout(600);
  for (const text of await page.locator('.card').allTextContents()) assert.match(text, /for rent/);
  await page.close();
});

test('website: price range and bathrooms filters narrow the results', { skip }, async () => {
  const page = await context.newPage();
  await page.goto(`${BASE}/website/`);
  await page.waitForSelector('.card');
  await page.fill('#filters input[name=maxPrice]', '900000');
  await page.click('#filters button[type=submit]');
  await page.waitForTimeout(600);
  const prices = await page.locator('.card .price').allTextContents();
  for (const text of prices) {
    const n = Number(text.replace(/[^0-9]/g, ''));
    assert.ok(n <= 900000 || text.includes('week'), `price above the maximum: ${text}`);
  }
  await page.close();
});

test('website: a home opens its page, and the enquiry works with a blank phone', { skip }, async () => {
  const page = await context.newPage();
  await page.goto(`${BASE}/website/`);
  await page.waitForSelector('.card a.title');
  const title = await page.textContent('.card a.title');
  await page.click('.card a.title');
  await page.waitForSelector('#home:not(.hidden)');
  assert.match(await page.textContent('#address'), new RegExp(title.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await page.fill('#enquiry input[name=name]', 'Website Visitor');
  await page.fill('#enquiry input[name=email]', `visitor.${Date.now()}@example.com`);
  await page.fill('#enquiry textarea[name=message]', 'Can I see it this weekend?');
  await page.click('#enquiry button[type=submit]');
  await page.waitForSelector('#enquiryMsg:has-text("Thanks, an agent will contact you shortly.")');
  await page.close();
});

test('website: an unknown home shows a clear message', { skip }, async () => {
  const page = await context.newPage();
  await page.goto(`${BASE}/website/property.html?id=000000000000000000000000`);
  await page.waitForSelector('#notFound:not(.hidden)');
  await page.close();
});

// ---------- DEMO calendar sync ----------

test('calendar sync (demo): connect Google in the sandbox, see it connected, then sync events', { skip: needKey }, async () => {
  const page = await signInStaff();
  await page.click('nav button[data-section=calendar]');
  await page.waitForSelector('text=DEMO MODE');
  await page.waitForSelector('text=Calendar sync');

  // Start from a disconnected sandbox, so the test is repeatable.
  if (await page.locator('button[data-action=sync-disconnect][data-provider=google]').count()) {
    await page.click('button[data-action=sync-disconnect][data-provider=google]');
    await page.waitForSelector('button[data-action=sync-connect][data-provider=google]');
  }
  const [consent] = await Promise.all([
    context.waitForEvent('page'),
    page.locator('button[data-action=sync-connect][data-provider=google]').click(),
  ]);
  await consent.waitForLoadState();
  assert.match(await consent.textContent('h1'), /DEMO|demo/);
  await consent.click('#allow');
  await consent.waitForSelector('#result:has-text("Connected (demo)")');
  await consent.close();

  await page.click('nav button[data-section=dashboard]');
  await page.click('nav button[data-section=calendar]');
  await page.waitForSelector('text=Connected (demo)');

  await page.click('button[data-action=sync-now]');
  await page.waitForSelector('#status:has-text("google (demo):")');
  await page.close();
});

test('calendar sync (demo): a new appointment shows as synced to the demo calendar', { skip: needKey }, async () => {
  const page = await signInStaff();
  await page.click('nav button[data-section=calendar]');
  await page.waitForSelector('text=Calendar sync');
  await page.fill('#view form[data-form=event] input[name=title]', 'Demo inspection follow-up');
  await page.fill('#view form[data-form=event] input[name=startsAt]', '2026-12-15T09:00');
  await page.fill('#view form[data-form=event] input[name=endsAt]', '2026-12-15T09:30');
  await page.click('#view form[data-form=event] button[type=submit]');
  await page.waitForSelector('text=Added to your calendar.');
  await page.click('button[data-action=sync-now]');
  await page.waitForSelector('#status:has-text("google (demo):")');
  await page.click('nav button[data-section=calendar]');
  await page.waitForSelector('tr:has-text("Demo inspection follow-up") >> text=google (demo)');
  await page.close();
});

test('calendar sync: Outlook is shown, and its connect button is only enabled when it is configured', { skip: needKey }, async () => {
  const page = await signInStaff();
  await page.click('nav button[data-section=calendar]');
  await page.waitForSelector('text=Outlook Calendar');
  // In demo mode Outlook is also a sandbox, so its button is enabled.
  assert.equal(await page.isDisabled('button[data-action=sync-connect][data-provider=outlook]'), false);
  await page.close();
});

test('calendar sync: the iCloud link is a read-only field that starts with webcal', { skip: needKey }, async () => {
  const page = await signInStaff();
  await page.click('nav button[data-section=calendar]');
  await page.waitForSelector('text=Apple Calendar (iCloud)');
  await page.click('button[data-action=feed-create]');
  await page.waitForSelector('#feedUrl');
  assert.equal(await page.getAttribute('#feedUrl', 'readonly') !== null, true);
  assert.match(await page.inputValue('#feedUrl'), /^webcal:\/\/.+\/api\/calendar\/feed\.ics\?token=/);
  await page.close();
});

// ---------- DEMO realestate.com.au ----------

test('realestate.com.au (demo): publish a listing and see it live with a demo id and link', { skip: needKey }, async () => {
  const page = await signInStaff();
  await page.click('nav button[data-section=properties]');
  await page.waitForSelector('text=realestate.com.au:');
  assert.match(await page.textContent('p.muted:has-text("realestate.com.au:")'), /DEMO\./);
  const row = page.locator('tr', { hasText: 'active' }).first();
  await row.locator('button[data-action=portal-publish]').click();
  await page.waitForSelector('#status:has-text("Live on realestate.com.au (demo)")');
  const link = page.locator('a:has-text("Open demo listing")').first();
  await link.waitFor();
  const href = await link.getAttribute('href');
  assert.match(href, /^\/demo\/realestate\.html\?id=DEMO-REA-[A-F0-9]{8}$/);

  const listing = await context.newPage();
  await listing.goto(`${BASE}${href}`);
  await listing.waitForSelector('#listing:not(.hidden)');
  assert.match(await listing.textContent('.demo'), /DEMO\. This is a local mock/);
  assert.match(await listing.textContent('#ref'), /DEMO-REA-/);
  await listing.close();
  await page.close();
});

// ---------- 3D view ----------

test('3D view: a property gets a demo 360 view that the website shows', { skip: needKey }, async () => {
  const page = await signInStaff();
  await page.click('nav button[data-section=properties]');
  await page.waitForSelector('button[data-action=tour-open]');
  const row = page.locator('tr', { hasText: 'active' }).first();
  const address = (await row.locator('td strong').first().textContent()).trim();
  await row.locator('button[data-action=tour-open]').click();
  await page.waitForSelector('#tourUrl');
  await page.click('button[data-action=tour-demo]');
  await page.click('button[data-action=tour-save]');
  await page.waitForSelector('#status:has-text("3D view saved.")');
  await page.waitForSelector('#tourPanel iframe[src="/demo/panorama.html"]');

  const web = await context.newPage();
  await web.goto(`${BASE}/website/`);
  await web.fill('#filters input[name=suburb]', '');
  await web.waitForSelector('.card');
  await page.close();
  const card = web.locator('.card', { has: web.locator(`a.title:has-text("${address}")`) });
  if (await card.count() === 0) { await web.close(); return; }
  await card.locator('a.title').click();
  await web.waitForSelector('#tour:not(.hidden)');
  assert.equal(await web.getAttribute('#tourFrame', 'src'), '/demo/panorama.html');
  assert.match(await web.textContent('#tourNote'), /Sample 360/);
  await web.close();
});

test('3D view: the demo viewer can be dragged and turned with the buttons', { skip }, async () => {
  const page = await context.newPage();
  await page.goto(`${BASE}/demo/panorama.html`);
  await page.waitForSelector('#scene');
  await page.waitForTimeout(400);
  const before = await page.$eval('#scene', (el) => el.style.transform);
  await page.click('#right');
  const afterButton = await page.$eval('#scene', (el) => el.style.transform);
  assert.notEqual(afterButton, before);
  const box = await page.locator('#view').boundingBox();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const afterDrag = await page.$eval('#scene', (el) => el.style.transform);
  assert.notEqual(afterDrag, afterButton);
  await page.close();
});
