'use strict';

const mongoose = require('mongoose');

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function parsePaging(query) {
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  return { limit, skip: (page - 1) * limit, page };
}

function isObjectId(v) {
  return mongoose.Types.ObjectId.isValid(String(v)) && String(new mongoose.Types.ObjectId(String(v))) === String(v);
}

function notFound(res, what = 'Not found') {
  return res.status(404).json({ error: what });
}

function forbidden(res, msg = 'You do not have access to this resource') {
  return res.status(403).json({ error: msg });
}

/** Builds the Mongo filter for property search. Shared by public and agent endpoints. */
function propertyFilter(query) {
  const filter = {};
  if (query.suburb) filter.suburb = new RegExp(`^${escapeRegex(query.suburb)}$`, 'i');
  if (query.postcode) filter.postcode = String(query.postcode);
  if (query.listingType) filter.listingType = query.listingType;
  if (query.propertyType) filter.propertyType = query.propertyType;
  if (query.status) filter.status = query.status;
  if (query.bedrooms) filter.bedrooms = { $gte: Number(query.bedrooms) };
  if (query.bathrooms) filter.bathrooms = { $gte: Number(query.bathrooms) };
  if (query.minPrice || query.maxPrice) {
    filter.price = {};
    if (query.minPrice) filter.price.$gte = Number(query.minPrice);
    if (query.maxPrice) filter.price.$lte = Number(query.maxPrice);
  }
  if (query.q) {
    const rx = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ address: rx }, { suburb: rx }, { description: rx }];
  }
  return filter;
}

module.exports = { escapeRegex, parsePaging, isObjectId, notFound, forbidden, propertyFilter };
