const config = require('../config/env');
const { prisma } = require('../config/database');
const { emitToUser, emitToRole } = require('../sockets');
const { sendEmail } = require('./email.service');

/**
 * Creates an in-app notification in PostgreSQL, pushes it via Socket.IO, and optionally emails when enabled.
 */
const notifyUser = async ({ userId, email = null, title, message, type = 'info', meta = {}, sendMail = false }) => {
  const notification = await prisma.notification.create({
    data: {
      userId,
      title,
      message,
      type,
      metadata: meta || undefined,
      isRead: false,
    },
  });

  emitToUser(userId, 'notification:new', notification);

  if (config.smtp.enabled && sendMail && email) {
    await sendEmail({
      to: email,
      subject: `[MMC] ${title}`,
      text: message,
      html: `<div style="font-family:Inter,sans-serif"><h3>${title}</h3><p>${message}</p></div>`,
    }).catch(() => {});
  }

  return notification;
};

const notifyRole = async ({ role, title, message, type = 'announcement', meta = {} }) => {
  const users = await prisma.user.findMany({
    where: {
      deletedAt: null,
      isActive: true,
      userRoles: { some: { role: { code: String(role).toUpperCase() } } },
    },
    select: { id: true },
  });

  if (users.length > 0) {
    await prisma.notification.createMany({
      data: users.map((u) => ({
        userId: u.id,
        title,
        message,
        type,
        metadata: meta || undefined,
        isRead: false,
      })),
    });
  }

  emitToRole(role, 'notification:new', { title, message, type, meta, createdAt: new Date().toISOString() });
  return users.length;
};

module.exports = { notifyUser, notifyRole };
