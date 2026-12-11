const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { prisma } = require('../config/database');
const { hashPassword, comparePassword } = require('../utils/password');
const { sendSuccess } = require('../utils/apiResponse');
const { UnauthorizedError, BadRequestError, ForbiddenError, NotFoundError } = require('../utils/errors');
const { sendEmail } = require('../services/email.service');
const { recordAudit } = require('../services/audit.service');
const { getPermissionsForRole } = require('../services/permissions.service');
const { getPublicBranding } = require('../services/branding.service');

const getPrimaryRole = (user) => {
  const codes = (user.userRoles || []).map((ur) => String(ur.role?.code || '').toLowerCase()).filter(Boolean);
  return codes[0] || 'student';
};

const signAccessToken = (user, primaryRole) =>
  jwt.sign(
    { id: user.id, email: user.email, role: primaryRole, name: user.fullName },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );

const sanitizeUser = (user) => {
  const roles = (user.userRoles || []).map((ur) => String(ur.role?.code || '').toLowerCase()).filter(Boolean);
  const primaryRole = roles[0] || 'student';
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    phone: user.phone,
    name: user.fullName,
    fullName: user.fullName,
    profilePhoto: user.profilePhoto,
    role: primaryRole,
    roles,
    isActive: user.isActive,
  };
};

const login = async (req, res, next) => {
  try {
    const { email, password, portalRole } = req.body;
    const identifier = String(email).toLowerCase().trim();

    const user = await prisma.user.findFirst({
      where: {
        deletedAt: null,
        OR: [{ email: identifier }, { username: identifier }],
      },
      include: { userRoles: { include: { role: true } } },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const roles = (user.userRoles || []).map((ur) => String(ur.role?.code || '').toLowerCase());
    if (portalRole && !roles.includes(portalRole.toLowerCase())) {
      throw new ForbiddenError(`This account does not have access to the ${portalRole} portal`);
    }

    const isMatch = await comparePassword(password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const activeRole = portalRole ? portalRole.toLowerCase() : getPrimaryRole(user);
    const token = signAccessToken(user, activeRole);

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await recordAudit({
      userId: user.id,
      action: 'LOGIN',
      entity: 'users',
      entityId: user.id,
      details: { portalRole: activeRole },
      ipAddress: req.ip,
    });

    const safeUser = sanitizeUser(user);
    safeUser.role = activeRole;
    safeUser.permissions = await getPermissionsForRole(activeRole);

    return sendSuccess(res, {
      message: 'Login successful',
      data: { token, user: safeUser },
    });
  } catch (err) {
    return next(err);
  }
};

const logout = async (req, res, next) => {
  try {
    if (req.user) {
      await recordAudit({
        userId: req.user.id,
        action: 'LOGOUT',
        entity: 'users',
        entityId: req.user.id,
        ipAddress: req.ip,
      });
    }
    return sendSuccess(res, { message: 'Logged out successfully' });
  } catch (err) {
    return next(err);
  }
};

const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    const user = await prisma.user.findFirst({
      where: { email: String(email).toLowerCase().trim(), deletedAt: null },
    });

    if (user && user.isActive && config.smtp.enabled) {
      const resetToken = jwt.sign(
        { id: user.id, purpose: 'password_reset' },
        config.jwt.resetSecret,
        { expiresIn: config.jwt.resetExpiresIn }
      );
      const resetUrl = `${config.clientUrl}/reset-password?token=${resetToken}`;
      const branding = await getPublicBranding();
      await sendEmail({
        to: user.email,
        subject: `${branding.institutionName} — Password Reset`,
        text: `Reset your password using this link: ${resetUrl}`,
        html: `<p>Click <a href="${resetUrl}">here</a> to reset your password. This link expires in 15 minutes.</p>`,
      });
    }

    return sendSuccess(res, {
      message: 'If the email exists, a password reset link has been sent.',
    });
  } catch (err) {
    return next(err);
  }
};

const resetPassword = async (req, res, next) => {
  try {
    const { token, newPassword } = req.body;
    let payload;
    try {
      payload = jwt.verify(token, config.jwt.resetSecret);
    } catch {
      throw new BadRequestError('Invalid or expired password reset token');
    }

    if (payload.purpose !== 'password_reset') {
      throw new BadRequestError('Invalid reset token purpose');
    }

    const user = await prisma.user.findUnique({ where: { id: payload.id } });
    if (!user) throw new NotFoundError('User not found');

    const passwordHash = await hashPassword(newPassword);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });

    await recordAudit({
      userId: user.id,
      action: 'RESET_PASSWORD',
      entity: 'users',
      entityId: user.id,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { message: 'Password has been reset successfully' });
  } catch (err) {
    return next(err);
  }
};

const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) throw new NotFoundError('User not found');

    const isMatch = await comparePassword(currentPassword, user.passwordHash);
    if (!isMatch) {
      throw new BadRequestError('Current password is incorrect');
    }

    const passwordHash = await hashPassword(newPassword);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });

    await recordAudit({
      userId: user.id,
      action: 'CHANGE_PASSWORD',
      entity: 'users',
      entityId: user.id,
      ipAddress: req.ip,
    });

    return sendSuccess(res, { message: 'Password updated successfully' });
  } catch (err) {
    return next(err);
  }
};

const getMe = async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: { userRoles: { include: { role: true } } },
    });
    if (!user) throw new NotFoundError('User not found');

    const safeUser = sanitizeUser(user);
    if (req.user.role) safeUser.role = req.user.role;
    safeUser.permissions = await getPermissionsForRole(safeUser.role);

    let profile = null;
    if (safeUser.role === 'student') {
      profile = await prisma.student.findUnique({ where: { userId: user.id } });
    } else if (safeUser.role === 'parent') {
      profile = await prisma.parent.findUnique({ where: { userId: user.id } });
    } else if (safeUser.role === 'warden') {
      profile = await prisma.warden.findUnique({ where: { userId: user.id } });
    }

    return sendSuccess(res, {
      data: {
        user: safeUser,
        profile,
      },
    });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  login,
  logout,
  forgotPassword,
  resetPassword,
  changePassword,
  getMe,
};
