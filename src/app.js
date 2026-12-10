'use strict';

const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const agentRoutes = require('./routes/agents');
const propertyRoutes = require('./routes/properties');
const dealRoutes = require('./routes/deals');
const leadRoutes = require('./routes/leads');
const buyerRoutes = require('./routes/buyers');
const inspectionRoutes = require('./routes/inspections');
const automationRoutes = require('./routes/automation');
const authRoutes = require('./routes/auth');
const auditRoutes = require('./routes/audit');
const feedRoutes = require('./routes/feeds');
const publicRoutes = require('./routes/public');
const calendarRoutes = require('./routes/calendar');
const { ValidationError } = require('./services/validate');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/health', (_req, res) => {
    const dbOk = mongoose.connection.readyState === 1;
    res.status(dbOk ? 200 : 503).json({ status: dbOk ? 'ok' : 'degraded', db: dbOk });
  });

  app.use('/api/public', publicRoutes);
  app.use('/api/agents', agentRoutes);
  app.use('/api/properties', propertyRoutes);
  app.use('/api/deals', dealRoutes);
  app.use('/api/leads', leadRoutes);
  app.use('/api/buyers', buyerRoutes);
  app.use('/api/inspections', inspectionRoutes);
  app.use('/api/automation', automationRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/audit-logs', auditRoutes);
  app.use('/api/feeds', feedRoutes);
  app.use('/api/calendar', calendarRoutes);

  app.use((req, res) => res.status(404).json({ error: 'Route not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof ValidationError) return res.status(400).json({ error: err.message, details: err.errors });
    if (err instanceof SyntaxError && err.status === 400) return res.status(400).json({ error: 'Invalid JSON body' });
    if (err.name === 'ValidationError' || err.name === 'CastError') return res.status(400).json({ error: err.message });
    if (err.code === 11000) return res.status(409).json({ error: 'Duplicate value', details: err.keyValue });
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
