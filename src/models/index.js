'use strict';

const mongoose = require('mongoose');
const crypto = require('crypto');
const {
  PROPERTY_TYPES, PROPERTY_STATUS, LISTING_TYPES, ENQUIRY_INTENTS, BUYER_INTENTS, FINANCE_STATUSES,
} = require('../services/validate');

const { Schema } = mongoose;

const buyerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    phone: { type: String, trim: true },
    intent: { type: String, enum: BUYER_INTENTS, required: true },
    minPrice: { type: Number, min: 0 },
    maxPrice: { type: Number, min: 0 },
    minBedrooms: { type: Number, default: 0, min: 0 },
    suburbs: [String],
    propertyTypes: [String],
    financeStatus: { type: String, enum: FINANCE_STATUSES, default: 'none' },
    owner: { type: Schema.Types.ObjectId, ref: 'Agent', required: true, index: true },
    assignedAgent: { type: Schema.Types.ObjectId, ref: 'Agent', index: true },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

const inspectionSchema = new Schema(
  {
    property: { type: Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    host: { type: Schema.Types.ObjectId, ref: 'Agent', required: true },
    startsAt: { type: Date, required: true, index: true },
    endsAt: { type: Date, required: true },
    attendees: [
      {
        name: { type: String, required: true },
        email: { type: String, required: true, lowercase: true },
        phone: String,
        financeStatus: { type: String, enum: FINANCE_STATUSES, default: 'none' },
        buyer: { type: Schema.Types.ObjectId, ref: 'Buyer' },
        at: { type: Date, default: Date.now },
        _id: false,
      },
    ],
  },
  { timestamps: true }
);

const scoringRuleSchema = new Schema(
  {
    field: { type: String, required: true, trim: true },
    op: { type: String, required: true },
    value: Schema.Types.Mixed,
    weight: { type: Number, required: true, min: 0, max: 100 },
    label: { type: String, default: '' },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const assignmentRuleSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    strategy: { type: String, required: true, enum: ['fixed', 'round_robin', 'least_loaded'] },
    pool: [{ type: Schema.Types.ObjectId, ref: 'Agent' }],
    fixedAgent: { type: Schema.Types.ObjectId, ref: 'Agent' },
    priority: { type: Number, required: true, default: 100 },
    minScore: { type: Number, min: 0, max: 100 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// Round robin position per assignment rule. _id is the rule id.
const assignmentCursorSchema = new Schema({ _id: String, index: { type: Number, default: 0 } }, { versionKey: false });

const sessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    agent: { type: Schema.Types.ObjectId, ref: 'Agent', required: true, index: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'Agent', index: true },
    action: { type: String, required: true, index: true },
    entityType: String,
    entityId: { type: String, index: true },
    detail: Schema.Types.Mixed,
    at: { type: Date, default: Date.now, index: true },
  },
  { versionKey: false }
);

// Queued buyer match alerts. Nothing is sent until a delivery worker is configured (needs SMTP or WhatsApp credentials).
const matchAlertSchema = new Schema(
  {
    buyer: { type: Schema.Types.ObjectId, ref: 'Buyer', required: true, index: true },
    property: { type: Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    score: { type: Number, required: true },
    reasons: [String],
    channel: { type: String, enum: ['email', 'whatsapp'], default: 'email' },
    recipient: { type: String, required: true },
    subject: { type: String, required: true },
    body: { type: String, required: true },
    status: { type: String, enum: ['queued', 'sent', 'failed'], default: 'queued', index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'Agent', index: true },
  },
  { timestamps: true }
);
matchAlertSchema.index({ buyer: 1, property: 1 }, { unique: true });

// Appointments and follow-ups. A follow-up uses startsAt as its due time, with a 30 minute block.
const calendarEventSchema = new Schema(
  {
    kind: { type: String, enum: ['appointment', 'follow_up'], required: true, index: true },
    title: { type: String, required: true, trim: true },
    startsAt: { type: Date, required: true, index: true },
    endsAt: { type: Date, required: true },
    status: { type: String, enum: ['scheduled', 'done', 'cancelled'], default: 'scheduled', index: true },
    agent: { type: Schema.Types.ObjectId, ref: 'Agent', required: true, index: true },
    lead: { type: Schema.Types.ObjectId, ref: 'Lead', index: true },
    property: { type: Schema.Types.ObjectId, ref: 'Property', index: true },
    location: { type: String, default: '' },
    notes: { type: String, default: '' },
    // Stable iCal UID, also used to avoid duplicating imported events.
    uid: { type: String, required: true, unique: true },
    importUid: { type: String, index: true, sparse: true },
    // Ids of this event on each connected provider, set after a successful sync.
    remoteIds: { google: String, outlook: String },
  },
  { timestamps: true }
);
calendarEventSchema.index({ agent: 1, importUid: 1 }, { unique: true, sparse: true });

// One row per agent and provider. Tokens are encrypted with CALENDAR_TOKEN_KEY.
const calendarConnectionSchema = new Schema(
  {
    agent: { type: Schema.Types.ObjectId, ref: 'Agent', required: true, index: true },
    provider: { type: String, enum: ['google', 'outlook'], required: true },
    accessTokenEnc: { type: String, select: false },
    refreshTokenEnc: { type: String, select: false },
    expiresAt: Date,
    lastSyncedAt: Date,
    lastError: String,
  },
  { timestamps: true }
);
calendarConnectionSchema.index({ agent: 1, provider: 1 }, { unique: true });

const agentSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    agency: { type: String, trim: true },
    apiKeyHash: { type: String, required: true, select: false },
    // Hash of the personal ICS feed token. Shown once when generated.
    calendarFeedHash: { type: String, select: false, index: true, sparse: true },
    role: { type: String, enum: ['principal', 'agent', 'viewer'], default: 'agent' },
    passwordHash: { type: String, select: false },
  },
  { timestamps: true }
);

const propertySchema = new Schema(
  {
    address: { type: String, required: true, trim: true },
    suburb: { type: String, required: true, trim: true, index: true },
    state: { type: String, default: 'NSW', trim: true },
    postcode: { type: String, required: true, match: /^\d{4}$/ },
    location: {
      type: { type: String, enum: ['Point'], default: 'Point' },
      coordinates: { type: [Number], default: undefined }, // [lng, lat]
    },
    listingType: { type: String, enum: LISTING_TYPES, required: true },
    propertyType: { type: String, enum: PROPERTY_TYPES, required: true },
    status: { type: String, enum: PROPERTY_STATUS, default: 'active', index: true },
    price: { type: Number, required: true, min: 0 },
    bedrooms: { type: Number, default: 0, min: 0 },
    bathrooms: { type: Number, default: 0, min: 0 },
    parking: { type: Number, default: 0, min: 0 },
    landArea: { type: Number, min: 0 }, // square metres
    floorArea: { type: Number, min: 0 }, // square metres
    description: { type: String, default: '' },
    features: [String],
    images: [String],
    isPublic: { type: Boolean, default: true, index: true },
    virtualTourUrl: { type: String, default: '' }, // 3D view: https tour link, or a /demo/ sample path
    listingAgent: { type: Schema.Types.ObjectId, ref: 'Agent', required: true, index: true },
    managingAgent: { type: Schema.Types.ObjectId, ref: 'Agent', index: true },
    sharedWith: [{ type: Schema.Types.ObjectId, ref: 'Agent' }],
    portal: {
      status: { type: String, enum: ['unpublished', 'published', 'failed'], default: 'unpublished' },
      externalId: String,
      url: String,
      lastAttemptAt: Date,
      publishedAt: Date,
      lastError: String,
    },
  },
  { timestamps: true }
);
propertySchema.index({ location: '2dsphere' }, { sparse: true });

const leadSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    intent: { type: String, enum: ENQUIRY_INTENTS, default: 'general' },
    message: { type: String, required: true },
    source: { type: String, default: 'website' },
    property: { type: Schema.Types.ObjectId, ref: 'Property', index: true },
    assignedAgent: { type: Schema.Types.ObjectId, ref: 'Agent', index: true },
    status: { type: String, enum: ['new', 'contacted', 'qualified', 'closed'], default: 'new' },
    notes: [{ body: String, agent: { type: Schema.Types.ObjectId, ref: 'Agent' }, at: { type: Date, default: Date.now } }],
    score: { type: Number, default: 0, min: 0, max: 100, index: true },
    scoreBand: { type: String, enum: ['hot', 'warm', 'cold'], default: 'cold' },
    scoreReasons: [String],
  },
  { timestamps: true }
);

const dealSchema = new Schema(
  {
    property: { type: Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    type: { type: String, enum: LISTING_TYPES, required: true },
    price: { type: Number, required: true, min: 0 },
    rate: { type: Number, required: true, min: 0, max: 1 },
    commissionTotal: { type: Number, required: true, min: 0 },
    // Stored snapshot of each agent's share, so later changes to rules do not rewrite history.
    shares: [
      {
        role: { type: String, enum: ['listing', 'selling', 'manager'], required: true },
        agent: { type: Schema.Types.ObjectId, ref: 'Agent', required: true, index: true },
        weight: Number,
        amount: { type: Number, required: true },
        _id: false,
      },
    ],
    closedAt: { type: Date, default: Date.now },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'Agent' },
  },
  { timestamps: true }
);

agentSchema.statics.hashKey = (key) => crypto.createHash('sha256').update(key).digest('hex');

const CalendarEvent = mongoose.model('CalendarEvent', calendarEventSchema);
const CalendarConnection = mongoose.model('CalendarConnection', calendarConnectionSchema);
const Agent = mongoose.model('Agent', agentSchema);
const Property = mongoose.model('Property', propertySchema);
const Lead = mongoose.model('Lead', leadSchema);
const Deal = mongoose.model('Deal', dealSchema);
const Buyer = mongoose.model('Buyer', buyerSchema);
const Inspection = mongoose.model('Inspection', inspectionSchema);
const ScoringRule = mongoose.model('ScoringRule', scoringRuleSchema);
const Session = mongoose.model('Session', sessionSchema);
const MatchAlert = mongoose.model('MatchAlert', matchAlertSchema);
const AuditLog = mongoose.model('AuditLog', auditLogSchema);
const AssignmentRule = mongoose.model('AssignmentRule', assignmentRuleSchema);
const AssignmentCursor = mongoose.model('AssignmentCursor', assignmentCursorSchema);

module.exports = {
  Agent, Property, Lead, Deal, Buyer, Inspection, ScoringRule, AssignmentRule, AssignmentCursor, Session, AuditLog, MatchAlert,
  CalendarEvent, CalendarConnection,
};
