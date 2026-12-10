'use strict';

const mongoose = require('mongoose');
const config = require('./config');
const { createApp } = require('./app');

async function start() {
  await mongoose.connect(config.mongoUri, { autoIndex: true });
  await mongoose.connection.syncIndexes();
  const app = createApp();
  app.listen(config.port, () => {
    console.log(`CRM listening on http://localhost:${config.port}`);
  });
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start', err);
    process.exit(1);
  });
}

module.exports = { start };
