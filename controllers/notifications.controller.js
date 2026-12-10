const { prisma } = require('../config/database');
const { sendSuccess } = require('../utils/apiResponse');
const { NotFoundError } = require('../utils/errors');
const { notifyRole } = require('../services/notification.service');
const { recordAudit } = require('../services/audit.service');
const { emitToRole } = require('../sockets');

const listMyNotifications = async (req, res, next) => {
  try {
    const items = await prisma.notification.findMany({
      where: { userId: req.user.id },
      take: 100,
      orderBy: { createdAt: 'desc' },
    });
    return sendSuccess(res, { data: items });
  } catch (err) {
    return next(err);
  }
};

const getUnreadCount = async (req, res, next) => {
  try {
    const count = await prisma.notification.count({
      where: { userId: req.user.id, isRead: false },
    });
    return sendSuccess(res, { data: { count } });
  } catch (err) {
    return next(err);
  }
};

const markRead = async (req, res, next) => {
  try {
    const updated = await prisma.notification.update({
      where: { id: req.params.id },
      data: { isRead: true, readAt: new Date() },
    });
    return sendSuccess(res, { data: updated });
  } catch (err) {
    return next(err);
  }
};

const markAllRead = async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return sendSuccess(res, { message: 'All notifications marked as read' });
  } catch (err) {
    return next(err);
  }
};

const listAnnouncements = async (req, res, next) => {
  try {
    const items = await prisma.announcement.findMany({
      where: { deletedAt: null },
      take: 100,
      orderBy: { createdAt: 'desc' },
      include: { createdBy: { select: { fullName: true } }, targetRole: { select: { code: true } } },
    });
    const formatted = items.map((a) => ({
      ...a,
      createdByName: a.createdBy?.fullName || 'Admin',
      targetRole: a.targetRole?.code?.toLowerCase() || 'all',
    }));
    return sendSuccess(res, { data: formatted });
  } catch (err) {
    return next(err);
  }
};

const createAnnouncement = async (req, res, next) => {
  try {
    const { title, message, targetRole = 'all' } = req.body;
    let targetRoleId = null;
    if (targetRole !== 'all') {
      const roleRow = await prisma.role.findUnique({ where: { code: targetRole.toUpperCase() } });
      targetRoleId = roleRow?.id || null;
    }

    const announcement = await prisma.announcement.create({
      data: {
        title,
        message,
        targetRoleId,
        createdByUserId: req.user.id,
        publishedAt: new Date(),
      },
    });

    const roles = targetRole === 'all' ? ['student', 'parent', 'warden'] : [targetRole];
    await Promise.all(
      roles.map((r) =>
        notifyRole({
          role: r,
          title,
          message,
          type: 'announcement',
          meta: { announcementId: announcement.id },
        })
      )
    );

    return sendSuccess(res, { statusCode: 201, message: 'Announcement published', data: announcement });
  } catch (err) {
    return next(err);
  }
};

const deleteAnnouncement = async (req, res, next) => {
  try {
    const { id } = req.params;
    const announcement = await prisma.announcement.findFirst({
      where: { id, deletedAt: null },
      include: { targetRole: { select: { code: true } } },
    });
    if (!announcement) {
      throw new NotFoundError('Announcement not found');
    }

    await prisma.$transaction(async (tx) => {
      await tx.announcement.update({
        where: { id },
        data: { deletedAt: new Date(), isActive: false },
      });

      await tx.notification.deleteMany({
        where: {
          type: 'announcement',
          OR: [
            { metadata: { path: ['announcementId'], equals: id } },
            { title: announcement.title, message: announcement.message },
          ],
        },
      });
    });

    await recordAudit({
      userId: req.user?.id,
      action: 'DELETE_ANNOUNCEMENT',
      entity: 'announcements',
      entityId: id,
      details: { title: announcement.title },
      ipAddress: req.ip,
    });

    const targetCode = announcement.targetRole?.code?.toLowerCase() || 'all';
    const rolesToRefresh =
      targetCode === 'all' ? ['admin', 'student', 'parent', 'warden'] : ['admin', targetCode];
    rolesToRefresh.forEach((r) => emitToRole(r, 'notification:refresh', { announcementId: id }));

    return sendSuccess(res, { message: 'Announcement and its notifications deleted' });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  listMyNotifications,
  getUnreadCount,
  markRead,
  markAllRead,
  listAnnouncements,
  createAnnouncement,
  deleteAnnouncement,
};
