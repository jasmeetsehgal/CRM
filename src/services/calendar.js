'use strict';

/** Calendar rules: validation, follow-up timing and the dashboard alert split. Pure functions, no database. */

const CALENDAR_KINDS = ['appointment', 'follow_up'];
const CALENDAR_STATUSES = ['scheduled', 'done', 'cancelled'];
const FOLLOW_UP_MINUTES = 30;
const OBJECT_ID = /^[a-f\d]{24}$/i;

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

/**
 * Checks a calendar event body. Appointments need startsAt and endsAt. Follow-ups need startsAt (the due time),
 * and endsAt defaults to 30 minutes later. partial: true skips required-field checks (used for PATCH).
 */
function validateCalendarEvent(body, { partial = false, kind } = {}) {
  const errors = {};
  const need = (key) => !partial || body[key] !== undefined;
  const effectiveKind = kind || body.kind;

  if (need('kind') && !CALENDAR_KINDS.includes(effectiveKind)) errors.kind = "must be 'appointment' or 'follow_up'";
  if (need('title') && !isNonEmptyString(body.title)) errors.title = 'title is required';
  if (body.status !== undefined && !CALENDAR_STATUSES.includes(body.status)) errors.status = `must be one of ${CALENDAR_STATUSES.join(', ')}`;
  for (const key of ['leadId', 'propertyId']) {
    if (body[key] !== undefined && body[key] !== null && !OBJECT_ID.test(String(body[key]))) errors[key] = `${key} must be an id`;
  }

  const startKey = effectiveKind === 'follow_up' && body.dueAt !== undefined ? 'dueAt' : 'startsAt';
  const startRaw = body[startKey] !== undefined ? body[startKey] : body.startsAt;
  if (need('startsAt') || body.dueAt !== undefined) {
    const start = new Date(startRaw);
    if (startRaw === undefined || Number.isNaN(start.getTime())) errors[startKey] = `${startKey} must be a date`;
    else if (body.endsAt !== undefined) {
      const end = new Date(body.endsAt);
      if (Number.isNaN(end.getTime())) errors.endsAt = 'endsAt must be a date';
      else if (end <= start) errors.endsAt = 'endsAt must be after the start';
    } else if (effectiveKind === 'appointment' && need('endsAt')) {
      errors.endsAt = 'endsAt is required for an appointment';
    }
  }
  return errors;
}

/** Start and end times as Dates. A follow-up without endsAt gets a 30 minute block. */
function resolveTimes(body) {
  const startsAt = new Date(body.startsAt !== undefined ? body.startsAt : body.dueAt);
  const endsAt = body.endsAt !== undefined
    ? new Date(body.endsAt)
    : new Date(startsAt.getTime() + FOLLOW_UP_MINUTES * 60e3);
  return { startsAt, endsAt };
}

/**
 * Splits events into what the dashboard shows.
 * - upcomingAppointments: scheduled appointments starting between now and now + hours.
 * - followUpsDue: scheduled follow-ups due between now and now + hours.
 * - overdueFollowUps: scheduled follow-ups whose time has passed. Only scheduled ones count.
 */
function buildAlerts(events, now = new Date(), hours = 48) {
  const horizon = now.getTime() + hours * 3600e3;
  const upcomingAppointments = [];
  const followUpsDue = [];
  const overdueFollowUps = [];
  for (const e of events) {
    if (e.status !== 'scheduled') continue;
    const t = new Date(e.startsAt).getTime();
    if (e.kind === 'appointment') {
      if (t >= now.getTime() && t <= horizon) upcomingAppointments.push(e);
    } else if (t < now.getTime()) {
      overdueFollowUps.push(e);
    } else if (t <= horizon) {
      followUpsDue.push(e);
    }
  }
  const byStart = (a, b) => new Date(a.startsAt) - new Date(b.startsAt);
  return {
    now: now.toISOString(),
    windowHours: hours,
    upcomingAppointments: upcomingAppointments.sort(byStart),
    followUpsDue: followUpsDue.sort(byStart),
    overdueFollowUps: overdueFollowUps.sort(byStart),
  };
}

module.exports = { CALENDAR_KINDS, CALENDAR_STATUSES, FOLLOW_UP_MINUTES, validateCalendarEvent, resolveTimes, buildAlerts };
