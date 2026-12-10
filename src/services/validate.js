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

function validateProperty(body, { partial = false } = {}) {
  const errors = {};
  const need = (key) => !partial || body[key] !== undefined;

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

function validateEnquiry(body) {
  const errors = {};
  if (!isNonEmptyString(body.name)) errors.name = 'name is required';
  if (!isNonEmptyString(body.email) || !EMAIL.test(body.email)) errors.email = 'a valid email is required';
  if (body.phone !== undefined && !/^[+\d\s()-]{6,20}$/.test(String(body.phone))) errors.phone = 'invalid phone number';
  if (body.intent !== undefined && !ENQUIRY_INTENTS.includes(body.intent)) {
    errors.intent = `must be one of ${ENQUIRY_INTENTS.join(', ')}`;
  }
  if (!isNonEmptyString(body.message)) errors.message = 'message is required';
  return errors;
}

function assertValid(errors) {
  if (Object.keys(errors).length > 0) throw new ValidationError(errors);
}

module.exports = {
  ValidationError,
  validateProperty,
  validateEnquiry,
  assertValid,
  PROPERTY_TYPES,
  PROPERTY_STATUS,
  LISTING_TYPES,
  ENQUIRY_INTENTS,
  EMAIL,
};
