'use strict';

class ValidationError extends Error {
  constructor(errors) {
    super('Validation failed');
    this.status = 400;
    this.errors = errors;
  }
}

const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROPERTY_TYPES = ['house', 'apartment', 'townhouse', 'villa', 'land', 'terrace', 'studio'];
const PROPERTY_STATUS = ['active', 'under_offer', 'sold', 'leased', 'withdrawn'];
const LISTING_TYPES = ['sale', 'lease'];
const ENQUIRY_INTENTS = ['buy', 'rent', 'sell', 'appraisal', 'general'];
const BUYER_INTENTS = ['buy', 'rent'];
const FINANCE_STATUSES = ['none', 'pre_approved', 'cash', 'subject_to_finance'];

// A 3D view is a https link (Matterport or similar) or a sample under /demo/. Nothing else, so no script URLs.
function isTourUrl(value) {
  if (value === '' || value === null) return true;
  if (typeof value !== 'string' || value.length > 500) return false;
  if (value.startsWith('/demo/')) return !value.includes('..') && !/\s/.test(value);
  return /^https:\/\/[^\s]+$/.test(value);
}

function validateProperty(body, { partial = false } = {}) {
  const errors = {};
  const need = (key) => !partial || body[key] !== undefined;
  if (body.virtualTourUrl !== undefined && !isTourUrl(body.virtualTourUrl)) {
    errors.virtualTourUrl = 'must be an https link, or a /demo/ sample path';
  }

  if (need('address') && !isNonEmptyString(body.address)) errors.address = 'address is required';
  if (need('suburb') && !isNonEmptyString(body.suburb)) errors.suburb = 'suburb is required';
  if (need('postcode') && !/^\d{4}$/.test(String(body.postcode))) errors.postcode = 'postcode must be 4 digits';
  if (need('listingType') && !LISTING_TYPES.includes(body.listingType)) errors.listingType = "must be 'sale' or 'lease'";
  if (need('propertyType') && !PROPERTY_TYPES.includes(body.propertyType)) {
    errors.propertyType = `must be one of ${PROPERTY_TYPES.join(', ')}`;
  }
  if (need('price') && (typeof body.price !== 'number' || !(body.price > 0))) errors.price = 'price must be a positive number';
  if (body.status !== undefined && !PROPERTY_STATUS.includes(body.status)) {
    errors.status = `must be one of ${PROPERTY_STATUS.join(', ')}`;
  }
  for (const key of ['bedrooms', 'bathrooms', 'parking']) {
    if (body[key] !== undefined && !(Number.isInteger(body[key]) && body[key] >= 0)) {
      errors[key] = 'must be a non-negative integer';
    }
  }
  if (body.landArea !== undefined && !(typeof body.landArea === 'number' && body.landArea >= 0)) {
    errors.landArea = 'must be a non-negative number (square metres)';
  }
  if (body.features !== undefined && !(Array.isArray(body.features) && body.features.every(isNonEmptyString))) {
    errors.features = 'must be an array of strings';
  }
  return errors;
}

// An optional field left blank in a form arrives as '' and counts as not given.
const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';
const PHONE = /^[+\d\s()-]{6,20}$/;

function validateEnquiry(body) {
  const errors = {};
  if (!isNonEmptyString(body.name)) errors.name = 'name is required';
  if (!isNonEmptyString(body.email) || !EMAIL.test(body.email)) errors.email = 'a valid email is required';
  if (!isBlank(body.phone) && !PHONE.test(String(body.phone).trim())) errors.phone = 'invalid phone number';
  if (body.intent !== undefined && !ENQUIRY_INTENTS.includes(body.intent)) {
    errors.intent = `must be one of ${ENQUIRY_INTENTS.join(', ')}`;
  }
  if (!isNonEmptyString(body.message)) errors.message = 'message is required';
  return errors;
}

function validateBuyer(body, { partial = false } = {}) {
  const errors = {};
  const need = (key) => !partial || body[key] !== undefined;
  const isMoney = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

  if (need('name') && !isNonEmptyString(body.name)) errors.name = 'name is required';
  if (need('email') && (!isNonEmptyString(body.email) || !EMAIL.test(body.email))) errors.email = 'a valid email is required';
  if (!isBlank(body.phone) && !PHONE.test(String(body.phone).trim())) errors.phone = 'invalid phone number';
  if (need('intent') && !BUYER_INTENTS.includes(body.intent)) errors.intent = "must be 'buy' or 'rent'";
  if (body.minPrice !== undefined && !isMoney(body.minPrice)) errors.minPrice = 'must be a non-negative number';
  if (body.maxPrice !== undefined && !isMoney(body.maxPrice)) errors.maxPrice = 'must be a non-negative number';
  if (isMoney(body.minPrice) && isMoney(body.maxPrice) && body.minPrice > body.maxPrice) {
    errors.maxPrice = 'maxPrice must be at least minPrice';
  }
  if (body.minBedrooms !== undefined && !(Number.isInteger(body.minBedrooms) && body.minBedrooms >= 0)) {
    errors.minBedrooms = 'must be a non-negative integer';
  }
  if (body.suburbs !== undefined && !(Array.isArray(body.suburbs) && body.suburbs.every(isNonEmptyString))) {
    errors.suburbs = 'must be an array of suburb names';
  }
  if (body.propertyTypes !== undefined && !(Array.isArray(body.propertyTypes)
    && body.propertyTypes.every((t) => PROPERTY_TYPES.includes(t)))) {
    errors.propertyTypes = `must contain only: ${PROPERTY_TYPES.join(', ')}`;
  }
  if (body.financeStatus !== undefined && !FINANCE_STATUSES.includes(body.financeStatus)) {
    errors.financeStatus = `must be one of ${FINANCE_STATUSES.join(', ')}`;
  }
  return errors;
}

const OBJECT_ID = /^[a-f\d]{24}$/i;
const { OPS } = require('./lead-score');
const { STRATEGIES } = require('./assignment');

function validateInspection(body) {
  const errors = {};
  if (!OBJECT_ID.test(String(body.propertyId || ''))) errors.propertyId = 'propertyId must be a property id';
  const start = new Date(body.startsAt);
  const end = new Date(body.endsAt);
  if (Number.isNaN(start.getTime())) errors.startsAt = 'startsAt must be a date';
  if (Number.isNaN(end.getTime())) errors.endsAt = 'endsAt must be a date';
  if (!errors.startsAt && !errors.endsAt && end <= start) errors.endsAt = 'endsAt must be after startsAt';
  return errors;
}

function validateCheckin(body) {
  const errors = {};
  if (!isNonEmptyString(body.name)) errors.name = 'name is required';
  if (!isNonEmptyString(body.email) || !EMAIL.test(body.email)) errors.email = 'a valid email is required';
  if (!isBlank(body.phone) && !PHONE.test(String(body.phone).trim())) errors.phone = 'invalid phone number';
  if (body.financeStatus !== undefined && !FINANCE_STATUSES.includes(body.financeStatus)) {
    errors.financeStatus = `must be one of ${FINANCE_STATUSES.join(', ')}`;
  }
  return errors;
}

function validateScoringRule(body) {
  const errors = {};
  if (!isNonEmptyString(body.field)) errors.field = 'field is required';
  if (!OPS.includes(body.op)) errors.op = `must be one of ${OPS.join(', ')}`;
  if (typeof body.weight !== 'number' || !Number.isFinite(body.weight) || body.weight < 0 || body.weight > 100) {
    errors.weight = 'weight must be a number from 0 to 100';
  }
  if (['equals', 'contains', 'gte', 'lte', 'in'].includes(body.op) && body.value === undefined) {
    errors.value = 'value is required for this operator';
  }
  return errors;
}

function validateAssignmentRule(body) {
  const errors = {};
  if (!isNonEmptyString(body.name)) errors.name = 'name is required';
  if (!STRATEGIES.includes(body.strategy)) errors.strategy = `must be one of ${STRATEGIES.join(', ')}`;
  const objectId = /^[a-f\d]{24}$/i;
  if (body.strategy === 'fixed' && !objectId.test(String(body.fixedAgentId || ''))) {
    errors.fixedAgentId = 'fixedAgentId is required for a fixed rule';
  }
  if (body.strategy !== 'fixed' && !(Array.isArray(body.pool) && body.pool.length > 0 && body.pool.every((id) => objectId.test(String(id))))) {
    errors.pool = 'pool must be a non-empty list of agent ids';
  }
  if (typeof body.priority !== 'number' || !Number.isInteger(body.priority)) errors.priority = 'priority must be an integer';
  if (body.minScore !== undefined && body.minScore !== null && !(typeof body.minScore === 'number' && body.minScore >= 0 && body.minScore <= 100)) {
    errors.minScore = 'minScore must be from 0 to 100';
  }
  return errors;
}

const ROLES = ['principal', 'agent', 'viewer'];

function validateLogin(body) {
  const errors = {};
  if (!isNonEmptyString(body.email) || !EMAIL.test(body.email)) errors.email = 'a valid email is required';
  if (!isNonEmptyString(body.password)) errors.password = 'password is required';
  return errors;
}

function validateUserUpdate(body) {
  const errors = {};
  if (body.role !== undefined && !ROLES.includes(body.role)) errors.role = `must be one of ${ROLES.join(', ')}`;
  if (body.password !== undefined && !(typeof body.password === 'string' && body.password.length >= 8)) {
    errors.password = 'password must be at least 8 characters';
  }
  if (body.role === undefined && body.password === undefined) errors.body = 'send role and/or password';
  return errors;
}

function assertValid(errors) {
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
}

module.exports = {
  ValidationError,
  validateProperty,
  validateEnquiry,
  validateBuyer,
  validateInspection,
  validateCheckin,
  validateScoringRule,
  validateAssignmentRule,
  validateLogin,
  validateUserUpdate,
  ROLES,
  assertValid,
  BUYER_INTENTS,
  FINANCE_STATUSES,
  PROPERTY_TYPES,
  PROPERTY_STATUS,
  LISTING_TYPES,
  ENQUIRY_INTENTS,
  EMAIL,
};
