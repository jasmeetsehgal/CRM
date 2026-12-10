'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validateCalendarEvent, resolveTimes, buildAlerts } = require('../src/services/calendar');
const { buildIcs, parseIcs, escapeText, unescapeText, fold } = require('../src/services/ics');
const { encryptSecret, decryptSecret, signState, verifyState } = require('../src/services/secrets');

const NOW = new Date('2026-12-10T22:00:00Z');
const H = 3600e3;

test('an appointment needs a title, a start and an end after the start', () => {
  assert.deepEqual(validateCalendarEvent({ kind: 'appointment', title: 'Inspect', startsAt: '2026-12-11T01:00:00Z', endsAt: '2026-12-11T02:00:00Z' }), {});
  const errs = validateCalendarEvent({ kind: 'appointment', title: ' ', startsAt: '2026-12-11T02:00:00Z', endsAt: '2026-12-11T01:00:00Z' });
  assert.ok(errs.title);
  assert.equal(errs.endsAt, 'endsAt must be after the start');
  assert.equal(validateCalendarEvent({ kind: 'appointment', title: 'x', startsAt: '2026-12-11T01:00:00Z' }).endsAt, 'endsAt is required for an appointment');
});

test('a follow-up needs only a due time, and the kind must be known', () => {
  assert.deepEqual(validateCalendarEvent({ kind: 'follow_up', title: 'Call back', dueAt: '2026-12-11T01:00:00Z' }), {});
  assert.equal(validateCalendarEvent({ kind: 'call', title: 'x', startsAt: '2026-12-11T01:00:00Z' }).kind, "must be 'appointment' or 'follow_up'");
  assert.equal(validateCalendarEvent({ kind: 'follow_up', title: 'x', dueAt: 'soon' }).dueAt, 'dueAt must be a date');
});

test('link ids must look like object ids', () => {
  const errs = validateCalendarEvent({ kind: 'follow_up', title: 'x', dueAt: '2026-12-11T01:00:00Z', leadId: 'nope' });
  assert.match(errs.leadId, /must be an id/);
});

test('a follow-up without an end gets a 30 minute block', () => {
  const { startsAt, endsAt } = resolveTimes({ kind: 'follow_up', dueAt: '2026-12-11T01:00:00Z' });
  assert.equal(startsAt.toISOString(), '2026-12-11T01:00:00.000Z');
  assert.equal(endsAt.toISOString(), '2026-12-11T01:30:00.000Z');
});

test('alerts split upcoming appointments, due follow-ups and overdue follow-ups', () => {
  const ev = (over) => ({ status: 'scheduled', kind: 'appointment', startsAt: new Date(NOW.getTime()), ...over });
  const events = [
    ev({ title: 'soon appt', startsAt: new Date(NOW.getTime() + 2 * H) }),
    ev({ title: 'far appt', startsAt: new Date(NOW.getTime() + 100 * H) }),
    ev({ kind: 'follow_up', title: 'due later', startsAt: new Date(NOW.getTime() + 5 * H) }),
    ev({ kind: 'follow_up', title: 'overdue', startsAt: new Date(NOW.getTime() - 3 * H) }),
    ev({ kind: 'follow_up', title: 'done one', status: 'done', startsAt: new Date(NOW.getTime() - 3 * H) }),
    ev({ title: 'cancelled appt', status: 'cancelled', startsAt: new Date(NOW.getTime() + 2 * H) }),
    ev({ title: 'past appt', startsAt: new Date(NOW.getTime() - 1 * H) }),
  ];
  const out = buildAlerts(events, NOW, 48);
  assert.deepEqual(out.upcomingAppointments.map((e) => e.title), ['soon appt']);
  assert.deepEqual(out.followUpsDue.map((e) => e.title), ['due later']);
  assert.deepEqual(out.overdueFollowUps.map((e) => e.title), ['overdue']);
  assert.equal(out.windowHours, 48);
});

test('ICS text is escaped and round-trips through the parser', () => {
  const raw = 'Tom, Ann; "x"\\ line\nnext';
  assert.equal(unescapeText(escapeText(raw)), raw);
  const ics = buildIcs({
    name: 'CRM: Jo',
    now: NOW,
    events: [{
      uid: 'abc@crm.local', kind: 'appointment', title: 'Open home, 12 Crown St', startsAt: new Date('2026-12-11T01:00:00Z'),
      endsAt: new Date('2026-12-11T02:00:00Z'), location: '12 Crown St', notes: raw, status: 'scheduled',
    }],
  });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261211T010000Z/);
  assert.match(ics, /SUMMARY:Appointment: Open home\\, 12 Crown St/);
  assert.match(ics, /STATUS:CONFIRMED/);
  const [back] = parseIcs(ics);
  assert.equal(back.uid, 'abc@crm.local');
  assert.equal(back.title, 'Appointment: Open home, 12 Crown St');
  assert.equal(back.notes, raw);
  assert.equal(back.startsAt.toISOString(), '2026-12-11T01:00:00.000Z');
});

test('cancelled events are marked CANCELLED in the feed', () => {
  const ics = buildIcs({ name: 'x', now: NOW, events: [{ uid: 'u', kind: 'follow_up', title: 't', startsAt: NOW, endsAt: NOW, status: 'cancelled' }] });
  assert.match(ics, /STATUS:CANCELLED/);
});

test('long lines fold at 75 octets and unfold on read, including multi-byte text', () => {
  const title = 'Café viewing with the buyers from Glebe Point Road ' .repeat(3);
  const ics = buildIcs({ name: 'x', now: NOW, events: [{ uid: 'u', kind: 'appointment', title, startsAt: NOW, endsAt: new Date(NOW.getTime() + H), status: 'scheduled' }] });
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `too long: ${line}`);
  assert.equal(parseIcs(ics)[0].title, `Appointment: ${title}`);
  assert.ok(fold('a'.repeat(200)).includes('\r\n '));
});

test('a date-only event is read as all day and gets a one-day end', () => {
  const [e] = parseIcs('BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:d1\r\nDTSTART;VALUE=DATE:20261212\r\nSUMMARY:Holiday\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n');
  assert.equal(e.allDay, true);
  assert.equal(e.endsAt.getTime() - e.startsAt.getTime(), 24 * H);
});

test('events without a start are skipped rather than failing the import', () => {
  assert.deepEqual(parseIcs('BEGIN:VEVENT\r\nUID:x\r\nSUMMARY:No start\r\nEND:VEVENT\r\n'), []);
});

test('provider tokens encrypt and decrypt, and a wrong key or tampered value fails', () => {
  const enc = encryptSecret('refresh-123', 'key-one-long-enough');
  assert.notEqual(enc, 'refresh-123');
  assert.equal(decryptSecret(enc, 'key-one-long-enough'), 'refresh-123');
  assert.throws(() => decryptSecret(enc, 'another-key'));
  const [iv, tag, data] = enc.split('.');
  assert.throws(() => decryptSecret(`${iv}.${tag}.${data.slice(0, -2)}AA`, 'key-one-long-enough'));
  assert.throws(() => encryptSecret('x', ''), /CALENDAR_TOKEN_KEY/);
});

test('OAuth state is signed, binds to the agent and expires', () => {
  const state = signState({ agentId: 'a1', provider: 'google' }, 'k-state');
  assert.deepEqual(verifyState(state, 'k-state').agentId, 'a1');
  assert.equal(verifyState(state, 'other'), null);
  assert.equal(verifyState(state.replace(/.$/, 'x'), 'k-state'), null);
  assert.equal(verifyState(signState({ agentId: 'a1' }, 'k-state', -1000), 'k-state'), null);
  assert.equal(verifyState(undefined, 'k-state'), null);
});
