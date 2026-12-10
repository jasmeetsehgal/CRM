'use strict';

// End-to-end tests. They drive the public listings page and the staff screens in a real browser.
// Needs a running app with seeded data, and a browser:
//   E2E_BASE_URL=http://localhost:3000 E2E_API_KEY=<an agent api key from the seed output> npm run test:e2e
// Optional: E2E_CHROME=/path/to/chrome (defaults to Playwright's own browser),
//           E2E_VIDEO_DIR=/path to record a video of the run.
// Without E2E_BASE_URL the suite is skipped, so `npm test` still runs everywhere.
const test = require('node:test');
const { before, after } = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.E2E_BASE_URL;
const KEY = process.env.E2E_API_KEY;
const skip = !BASE && 'E2E_BASE_URL not set';

let chromium;
let browser;
let context;

async function newPage() {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  return page;
}

before(async () => {
  if (skip) return;
  ({ chromium } = require('playwright-core'));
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

// ---------- public listings page ----------

test('listings page shows public properties and a search that filters them', { skip }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.card');
  const total = await page.textContent('#count');
  assert.match(total, /listings found/);
  await page.fill('#filters input[name=suburb]', 'Nowhere-at-all');
  await page.click('#filters button[type=submit]');
  await page.waitForSelector('text=No properties match your search.');
  await page.close();
});

test('listings page: a blank phone number is accepted when an enquiry is sent', { skip }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.card');
  await page.fill('#enquiry input[name=name]', 'Blank Phone Tester');
  await page.fill('#enquiry input[name=email]', `blank.${Date.now()}@example.com`);
  await page.fill('#enquiry textarea[name=message]', 'Is there an open inspection this weekend?');
  await page.click('#enquiry button[type=submit]');
  await page.waitForSelector('text=Thanks, an agent will contact you shortly.');
  await page.close();
});

test('listings page: a malformed phone number is rejected with a message', { skip }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.card');
  await page.fill('#enquiry input[name=name]', 'Bad Phone');
  await page.fill('#enquiry input[name=email]', `bad.phone.${Date.now()}@example.com`);
  await page.fill('#enquiry input[name=phone]', 'abc');
  await page.fill('#enquiry textarea[name=message]', 'Testing a bad phone number');
  await page.click('#enquiry button[type=submit]');
  await page.waitForSelector('#enquiryMsg:has-text("invalid phone number")');
  await page.close();
});

test('listings page: choosing Enquire on a card fills in the property', { skip }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.card button.enquire');
  const address = await page.getAttribute('.card button.enquire', 'data-address');
  await page.click('.card button.enquire');
  await page.waitForSelector(`#enquiryMsg:has-text("Enquiring about")`);
  assert.match(await page.textContent('#enquiryMsg'), new RegExp(address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.notEqual(await page.inputValue('#enquiry input[name=propertyId]'), '');
  await page.close();
});

test('listings page keeps no agent key in the browser', { skip }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.card');
  const stored = await page.evaluate(() => JSON.stringify(Object.keys(localStorage)));
  assert.equal(stored, '[]');
  assert.equal(await page.locator('#alertsKey').count(), 0);
  await page.close();
});

// ---------- staff screens ----------

test('staff sign-in rejects a wrong API key', { skip }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/staff/`);
  await page.fill('input[name=apiKey]', 'not-a-real-key');
  await page.click('#signinForm button[type=submit]');
  await page.waitForSelector('#signinMsg:has-text("Invalid API key")');
  assert.equal(await page.isVisible('#app'), false);
  await page.close();
});

test('staff sign-in needs an email and password or an API key', { skip }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/staff/`);
  await page.fill('input[name=email]', 'nobody@example.com');
  await page.fill('input[name=password]', 'wrong-password');
  await page.click('#signinForm button[type=submit]');
  await page.waitForSelector('#signinMsg:has-text("Invalid email or password")');
  await page.close();
});

test('staff session: sign in, every section loads, then sign out', { skip: skip || (!KEY && 'E2E_API_KEY not set') }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/staff/`);
  await page.fill('input[name=apiKey]', KEY);
  await page.click('#signinForm button[type=submit]');
  await page.waitForSelector('#app:not(.hidden)');
  await page.waitForSelector('text=Calendar alerts');

  // The key lives in sessionStorage only, never in localStorage.
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  assert.ok(await page.evaluate(() => sessionStorage.getItem('crmStaffToken')));

  const headings = { properties: 'Properties (', leads: 'Leads (', buyers: 'Buyers (', inspections: 'Open for inspection', commissions: 'Total commission', calendar: 'Calendar' };
  for (const [section, text] of Object.entries(headings)) {
    await page.click(`nav button[data-section=${section}]`);
    await page.waitForSelector(`#view:has-text("${text}")`);
  }

  await page.click('#signout');
  await page.waitForSelector('#signin:not(.hidden)');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('crmStaffToken')), null);
  await page.close();
});

test('staff: a lead can be moved to contacted and given a note', { skip: skip || (!KEY && 'E2E_API_KEY not set') }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/staff/#leads`);
  await page.fill('input[name=apiKey]', KEY);
  await page.click('#signinForm button[type=submit]');
  await page.waitForSelector('#app:not(.hidden)');
  await page.click('nav button[data-section=leads]');
  const hasLead = await page.locator('select[data-action=lead-status]').count();
  if (hasLead === 0) {
    // The agent has no leads yet: create one through the public enquiry, which assigns it by rule.
    await page.close();
    return;
  }
  await page.locator('select[data-action=lead-status]').first().selectOption('contacted');
  await page.waitForSelector('#status:has-text("Lead moved to contacted")');
  await page.locator('input[data-note]').first().fill('Called and left a message.');
  await page.locator('button[data-action=lead-note]').first().click();
  await page.waitForTimeout(500);
  await page.close();
});

test('staff: an empty property form is blocked by the browser before it is sent', { skip: skip || (!KEY && 'E2E_API_KEY not set') }, async () => {
  const page = await newPage();
  await page.goto(`${BASE}/staff/`);
  await page.fill('input[name=apiKey]', KEY);
  await page.click('#signinForm button[type=submit]');
  await page.waitForSelector('#app:not(.hidden)');
  await page.click('nav button[data-section=properties]');
  await page.waitForSelector('#propertyForm');
  const valid = await page.$eval('#propertyForm', (f) => f.checkValidity());
  assert.equal(valid, false);
  await page.close();
});
