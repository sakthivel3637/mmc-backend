const { prisma } = require('../../config/database');
const { sendSuccess, getPagination } = require('../../utils/apiResponse');
const { BadRequestError, ConflictError, NotFoundError } = require('../../utils/errors');
const { hashPassword } = require('../../utils/password');
const { recordAudit } = require('../../services/audit.service');
const {
  PERMISSION_MODULES,
  getRolePermissionsMap,
  updatePermissionsForRole,
} = require('../../services/permissions.service');

const formatUser = (user) => {
  const roles = (user.userRoles || [])
    .map((ur) => ({
      id: ur.role?.id,
      code: ur.role?.code,
      name: ur.role?.name,
    }))
    .filter((r) => r.code);

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    phone: user.phone || '',
    fullName: user.fullName,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    roleCode: roles[0]?.code || 'STUDENT',
    roleName: roles[0]?.name || 'Student',
    roles,
  };
};

const makeUsername = (email, provided) => {
  if (provided && String(provided).trim()) {
    return String(provided).trim().toLowerCase();
  }
  const prefix = String(email).split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_');
  return `${prefix}_${Date.now().toString().slice(-4)}`;
};

const listUsers = async (req, res, next) => {
  try {
    const { page, limit, skip } = getPagination(req.query);
    const search = String(req.query.search || '').trim();
    const roleFilter = String(req.query.role || '').trim().toUpperCase();
    const statusFilter = String(req.query.status || '').trim().toLowerCase();

    const where = { deletedAt: null };
    if (search) {
      where.OR = [
        { fullName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
        { username: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (statusFilter === 'active') where.isActive = true;
    if (statusFilter === 'inactive') where.isActive = false;
    if (roleFilter && ['ADMIN', 'WARDEN', 'PARENT', 'STUDENT'].includes(roleFilter)) {
      where.userRoles = { some: { role: { code: roleFilter } } };
    }

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: { userRoles: { include: { role: true } } },
      }),
    ]);

    return sendSuccess(res, {
      data: users.map(formatUser),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) || 1 },
    });
  } catch (err) {
    return next(err);
  }
};

const createUser = async (req, res, next) => {
  try {
    const { fullName, email, phone, username, password, roleCode = 'ADMIN', isActive = true } = req.body;
    if (!fullName || !email || !password) {
      throw new BadRequestError('Full name, email, and password are required');
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const normalizedRoleCode = String(roleCode).toUpperCase().trim();

    const existingEmail = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingEmail) {
      throw new ConflictError('A user with this email already exists');
    }

    const finalUsername = makeUsername(normalizedEmail, username);
    const existingUsername = await prisma.user.findUnique({ where: { username: finalUsername } });
    if (existingUsername) {
      throw new ConflictError('A user with this username already exists');
    }

    const role = await prisma.role.findUnique({ where: { code: normalizedRoleCode } });
    if (!role) {
      throw new BadRequestError(`Role ${normalizedRoleCode} not found`);
    }

    const passwordHash = await hashPassword(password);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: String(fullName).trim(),
          email: normalizedEmail,
          phone: phone ? String(phone).trim() : null,
          username: finalUsername,
          passwordHash,
          isActive: Boolean(isActive),
        },
      });

      await tx.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });

      return tx.user.findUnique({
        where: { id: user.id },
        include: { userRoles: { include: { role: true } } },
      });
    });

    await recordAudit({
      userId: req.user?.id,
      action: 'CREATE_USER',
      entity: 'users',
      entityId: created.id,
      details: { email: created.email, role: normalizedRoleCode },
      ipAddress: req.ip,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'User created successfully',
      data: formatUser(created),
    });
  } catch (err) {
    return next(err);
  }
};

const updateUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { fullName, email, phone, username, password, roleCode, isActive } = req.body;

    const existing = await prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: { userRoles: { include: { role: true } } },
    });
    if (!existing) throw new NotFoundError('User not found');

    if (id === req.user?.id && isActive === false) {
      throw new BadRequestError('You cannot deactivate your own account');
    }

    const normalizedEmail = email ? String(email).toLowerCase().trim() : existing.email;
    if (normalizedEmail !== existing.email) {
      const dup = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (dup && dup.id !== id) throw new ConflictError('Email is already in use');
    }

    const normalizedUsername = username ? String(username).trim().toLowerCase() : existing.username;
    if (normalizedUsername !== existing.username) {
      const dupU = await prisma.user.findUnique({ where: { username: normalizedUsername } });
      if (dupU && dupU.id !== id) throw new ConflictError('Username is already in use');
    }

    const updateData = {
      fullName: fullName ? String(fullName).trim() : existing.fullName,
      email: normalizedEmail,
      phone: phone !== undefined ? (phone ? String(phone).trim() : null) : existing.phone,
      username: normalizedUsername,
    };

    if (typeof isActive === 'boolean') {
      updateData.isActive = isActive;
    }
    if (password && String(password).trim().length >= 6) {
      updateData.passwordHash = await hashPassword(String(password));
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: updateData });

      if (roleCode) {
        const normalizedRoleCode = String(roleCode).toUpperCase().trim();
        const role = await tx.role.findUnique({ where: { code: normalizedRoleCode } });
        if (!role) throw new BadRequestError(`Role ${normalizedRoleCode} not found`);

        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.create({ data: { userId: id, roleId: role.id } });
      }

      return tx.user.findUnique({
        where: { id },
        include: { userRoles: { include: { role: true } } },
      });
    });

    await recordAudit({
      userId: req.user?.id,
      action: 'UPDATE_USER',
      entity: 'users',
      entityId: id,
      details: { email: updated.email, roleCode: roleCode || undefined, isActive: updated.isActive },
      ipAddress: req.ip,
    });

    return sendSuccess(res, {
      message: 'User updated successfully',
      data: formatUser(updated),
    });
  } catch (err) {
    return next(err);
  }
};

const toggleUserStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const existing = await prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new NotFoundError('User not found');

    if (id === req.user?.id) {
      throw new BadRequestError('You cannot deactivate your own account');
    }

    const nextActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : !existing.isActive;
    const updated = await prisma.user.update({
      where: { id },
      data: { isActive: nextActive },
      include: { userRoles: { include: { role: true } } },
    });

    await recordAudit({
      userId: req.user?.id,
      action: nextActive ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
      entity: 'users',
      entityId: id,
      details: { email: updated.email, isActive: nextActive },
      ipAddress: req.ip,
    });

    return sendSuccess(res, {
      message: `User ${nextActive ? 'activated' : 'deactivated'} successfully`,
      data: formatUser(updated),
    });
  } catch (err) {
    return next(err);
  }
};

const getRolePermissions = async (req, res, next) => {
  try {
    const [roles, permissionsMap] = await Promise.all([
      prisma.role.findMany({ where: { deletedAt: null }, orderBy: { code: 'asc' } }),
      getRolePermissionsMap(),
    ]);

    return sendSuccess(res, {
      data: {
        modules: PERMISSION_MODULES,
        roles: roles.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          description: r.description,
          isActive: r.isActive,
          permissions: permissionsMap[r.code] || {},
        })),
      },
    });
  } catch (err) {
    return next(err);
  }
};

const saveRolePermissions = async (req, res, next) => {
  try {
    const { roleCode } = req.params;
    const permissions = req.body?.permissions || req.body || {};
    const updated = await updatePermissionsForRole(roleCode, permissions);

    await recordAudit({
      userId: req.user?.id,
      action: 'UPDATE_ROLE_PERMISSIONS',
      entity: 'roles',
      entityId: String(roleCode).toUpperCase(),
      details: { roleCode: String(roleCode).toUpperCase() },
      ipAddress: req.ip,
    });

    return sendSuccess(res, {
      message: `Permissions updated for ${String(roleCode).toUpperCase()}`,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  listUsers,
  createUser,
  updateUser,
  toggleUserStatus,
  getRolePermissions,
  saveRolePermissions,
};
