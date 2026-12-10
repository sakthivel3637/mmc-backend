const { prisma } = require('../config/database');

const recordAudit = async ({ userId = null, action, entity, entityId = null, details = null, ipAddress = null }) => {
  try {
    return await prisma.auditLog.create({
      data: {
        userId,
        action,
        entity,
        entityId: entityId ? String(entityId) : null,
        details: details || undefined,
        ipAddress,
      },
    });
  } catch (err) {
    console.error('[AuditLog Error]', err.message);
    return null;
  }
};

module.exports = { recordAudit };
