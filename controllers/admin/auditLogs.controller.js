const { prisma } = require('../../config/database');
const { sendSuccess } = require('../../utils/apiResponse');

const buildAuditWhere = (query = {}) => {
  const { search, action, entity, userId, role, startDate, endDate } = query;
  const where = {};

  if (action) where.action = String(action).trim();
  if (entity) where.entity = String(entity).trim();
  if (userId) where.userId = String(userId).trim();

  if (role) {
    where.user = {
      userRoles: {
        some: {
          role: { code: String(role).trim().toUpperCase() },
        },
      },
    };
  }

  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) {
      const start = new Date(startDate);
      if (!Number.isNaN(start.getTime())) {
        start.setHours(0, 0, 0, 0);
        where.createdAt.gte = start;
      }
    }
    if (endDate) {
      const end = new Date(endDate);
      if (!Number.isNaN(end.getTime())) {
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
    if (Object.keys(where.createdAt).length === 0) delete where.createdAt;
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { action: { contains: q, mode: 'insensitive' } },
      { entity: { contains: q, mode: 'insensitive' } },
      { entityId: { contains: q, mode: 'insensitive' } },
      { ipAddress: { contains: q, mode: 'insensitive' } },
      { user: { fullName: { contains: q, mode: 'insensitive' } } },
      { user: { email: { contains: q, mode: 'insensitive' } } },
    ];
  }

  return where;
};

const formatAuditRow = (log) => ({
  id: log.id,
  userId: log.userId,
  actorName: log.user?.fullName || 'System',
  actorEmail: log.user?.email || '',
  actorRole:
    log.user?.userRoles?.map((ur) => ur.role?.code).filter(Boolean).join(', ') || 'SYSTEM',
  action: log.action,
  entity: log.entity,
  entityId: log.entityId || '',
  details: log.details || null,
  ipAddress: log.ipAddress || '',
  createdAt: log.createdAt,
});

const listAuditLogs = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const where = buildAuditWhere(req.query);

    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              userRoles: {
                include: {
                  role: { select: { code: true, name: true } },
                },
              },
            },
          },
        },
      }),
    ]);

    return sendSuccess(res, {
      data: {
        items: rows.map(formatAuditRow),
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    return next(err);
  }
};

const getAuditLogFilters = async (req, res, next) => {
  try {
    const [actionsRaw, entitiesRaw, rolesRaw] = await Promise.all([
      prisma.auditLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' },
      }),
      prisma.auditLog.findMany({
        distinct: ['entity'],
        select: { entity: true },
        orderBy: { entity: 'asc' },
      }),
      prisma.role.findMany({
        select: { code: true, name: true },
        orderBy: { code: 'asc' },
      }),
    ]);

    return sendSuccess(res, {
      data: {
        actions: actionsRaw.map((a) => a.action).filter(Boolean),
        entities: entitiesRaw.map((e) => e.entity).filter(Boolean),
        roles: rolesRaw,
      },
    });
  } catch (err) {
    return next(err);
  }
};

const escapeCsv = (value) => {
  if (value === null || value === undefined) return '""';
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return `"${str.replace(/"/g, '""')}"`;
};

const exportAuditLogs = async (req, res, next) => {
  try {
    const where = buildAuditWhere(req.query);
    const rows = await prisma.auditLog.findMany({
      where,
      take: 5000,
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            fullName: true,
            email: true,
            userRoles: {
              include: {
                role: { select: { code: true } },
              },
            },
          },
        },
      },
    });

    const headers = ['Timestamp', 'Actor', 'Email', 'Role', 'Action', 'Entity', 'Entity ID', 'IP Address', 'Details'];
    const lines = [headers.map(escapeCsv).join(',')];

    for (const row of rows.map(formatAuditRow)) {
      lines.push(
        [
          row.createdAt ? new Date(row.createdAt).toISOString() : '',
          row.actorName,
          row.actorEmail,
          row.actorRole,
          row.action,
          row.entity,
          row.entityId,
          row.ipAddress,
          row.details ? JSON.stringify(row.details) : '',
        ]
          .map(escapeCsv)
          .join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="audit-logs.csv"');
    return res.status(200).send(lines.join('\n'));
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  listAuditLogs,
  getAuditLogFilters,
  exportAuditLogs,
};
