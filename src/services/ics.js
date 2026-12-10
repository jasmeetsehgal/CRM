'use strict';

/**
 * Minimal RFC 5545 reader and writer for calendar events. Used by the per-agent feed (iCloud subscribes to it)
 * and by import. Times are always UTC. Floating or TZID times are read as UTC, which is a known gap.
 */

const CRLF = '\r\n';

function escapeText(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function unescapeText(s) {
  return String(s).replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
}

/** Folds a content line at 75 octets, continuation lines start with a space. */
function fold(line) {
  const out = [];
  let rest = line;
  let first = true;
  while (Buffer.byteLength(rest, 'utf8') > (first ? 75 : 74)) {
    let cut = first ? 75 : 74;
    // Do not split a multi-byte character.
    while (Buffer.byteLength(rest.slice(0, cut), 'utf8') > (first ? 75 : 74)) cut -= 1;
    let chars = rest.slice(0, cut);
    // Cut by characters, so measure again with the actual slice.
    out.push(first ? chars : ` ${chars}`);
    rest = rest.slice(cut);
    first = false;
  }
  out.push(first ? rest : ` ${rest}`);
  return out.join(CRLF);
}

function icsDate(d) {
  return new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/**
 * @param {object} opts
 * @param {string} opts.name       Calendar name shown in the client.
 * @param {Array}  opts.events     Items with uid, title, startsAt, endsAt, location, notes, status, kind.
 * @param {Date}   [opts.now]      DTSTAMP value. Pass a fixed date in tests.
 */
function buildIcs({ name, events, now = new Date() }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Sydney Property CRM//Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name || 'CRM')}`,
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const e of events) {
    const label = e.kind === 'follow_up' ? 'Follow-up' : 'Appointment';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeText(e.uid)}`,
      `DTSTAMP:${icsDate(now)}`,
      `DTSTART:${icsDate(e.startsAt)}`,
      `DTEND:${icsDate(e.endsAt)}`,
      `SUMMARY:${escapeText(`${label}: ${e.title}`)}`,
    );
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (e.notes) lines.push(`DESCRIPTION:${escapeText(e.notes)}`);
    lines.push(`STATUS:${e.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join(CRLF) + CRLF;
}

/** Joins folded lines back together. */
function unfold(text) {
  return String(text).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/).filter((l) => l.length);
}

/** Parses VEVENT blocks. Returns [{uid, title, startsAt, endsAt, location, notes, allDay}]. Skips events it cannot read. */
function parseIcs(text) {
  const events = [];
  let current = null;
  for (const line of unfold(text)) {
    if (line === 'BEGIN:VEVENT') { current = {}; continue; }
    if (line === 'END:VEVENT') {
      if (current) {
        const built = toEvent(current);
        if (built) events.push(built);
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const head = line.slice(0, idx);
    const value = line.slice(idx + 1);
    const name = head.split(';')[0].toUpperCase();
    const params = head.split(';').slice(1).join(';').toUpperCase();
    if (name === 'DTSTART' || name === 'DTEND') {
      current[name] = parseIcsDate(value);
      if (params.includes('VALUE=DATE') || /^\d{8}$/.test(value)) current.allDay = true;
    } else if (['UID', 'SUMMARY', 'LOCATION', 'DESCRIPTION'].includes(name)) {
      current[name] = unescapeText(value);
    }
  }
  return events;
}

function parseIcsDate(v) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00'] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)));
  return Number.isNaN(date.getTime()) ? null : date;
}

function toEvent(raw) {
  if (!raw.DTSTART) return null;
  const startsAt = raw.DTSTART;
  let endsAt = raw.DTEND || new Date(startsAt.getTime() + (raw.allDay ? 24 * 3600e3 : 3600e3));
  if (endsAt <= startsAt) endsAt = new Date(startsAt.getTime() + 3600e3);
  return {
    uid: raw.UID || null,
    title: raw.SUMMARY || 'Untitled',
    startsAt,
    endsAt,
    location: raw.LOCATION || '',
    notes: raw.DESCRIPTION || '',
    allDay: Boolean(raw.allDay),
  };
}

module.exports = { buildIcs, parseIcs, escapeText, unescapeText, fold, icsDate };
