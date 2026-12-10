'use strict';

const { AuditLog } = require('../models');

/** Records a write. actorId is null for admin-token and public actions. */
function recordAudit({ actorId = null, action, entityType, entityId, detail = {} }) {
  return AuditLog.create({
    actor: actorId || undefined,
    action,
    entityType,
    entityId: entityId ? String(entityId) : undefined,
    detail,
  });
}

module.exports = { recordAudit };
