'use strict';

/**
 * An agent can see and edit a property when they list it, manage it, or it has been shared with them.
 * Only the listing agent can share a property with others.
 */
function canAccess(property, agentId) {
  const id = String(agentId);
  return (
    String(property.listingAgent) === id ||
    (property.managingAgent && String(property.managingAgent) === id) ||
    (property.sharedWith || []).some((a) => String(a) === id)
  );
}

function canEdit(property, agentId) {
  const id = String(agentId);
  return String(property.listingAgent) === id || (property.managingAgent && String(property.managingAgent) === id);
}

function isListingAgent(property, agentId) {
  return String(property.listingAgent) === String(agentId);
}

module.exports = { canAccess, canEdit, isListingAgent };
