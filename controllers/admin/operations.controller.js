const { prisma } = require('../../config/database');
const { sendSuccess } = require('../../utils/apiResponse');
const { adminOverrideLeave, formatLeave } = require('../../services/leave.service');
const { recordAudit } = require('../../services/audit.service');

const STATUS_TO_ENUM = {
  'Pending Parent Approval': 'PENDING_PARENT_APPROVAL',
  'Parent Rejected': 'PARENT_REJECTED',
  'Pending Warden Approval': 'PENDING_WARDEN_APPROVAL',
  'Warden Rejected': 'WARDEN_REJECTED',
  'Leave Granted': 'LEAVE_GRANTED',
  Cancelled: 'CANCELLED',
};

const listAllLeaves = async (req, res, next) => {
  try {
    const { status } = req.query;
    const where = {};
    if (status) {
      where.status = STATUS_TO_ENUM[status] || String(status).toUpperCase().replace(/\s+/g, '_');
    }
    const items = await prisma.leaveApplication.findMany({
      where,
      take: 1000,
      orderBy: { createdAt: 'desc' },
      include: {
        student: { include: { hostelAllocations: { where: { status: 'ACTIVE' }, include: { room: true } } } },
        leaveType: true,
        approvalHistory: { orderBy: { actedAt: 'asc' }, include: { actor: true } },
      },
    });
    return sendSuccess(res, { data: items.map(formatLeave) });
  } catch (err) {
    return next(err);
  }
};

const overrideLeave = async (req, res, next) => {
  try {
    const updated = await adminOverrideLeave({
      user: req.user,
      leaveId: req.params.id,
      status: req.body.status,
      comments: req.body.comments,
    });
    return sendSuccess(res, { message: 'Leave status overridden', data: updated });
  } catch (err) {
    return next(err);
  }
};

const getReports = async (req, res, next) => {
  try {
    const { type = 'students' } = req.query;
    if (type === 'students') {
      const rows = await prisma.student.findMany({ where: { deletedAt: null }, take: 2000, orderBy: { createdAt: 'desc' } });
      return sendSuccess(res, {
        data: rows.map((s) => ({
          id: s.id,
          studentId: s.studentCode,
          registerNumber: s.registerNumber,
          fullName: s.fullName,
          email: s.email,
          phone: s.phone,
          status: s.status,
        })),
      });
    }
    if (type === 'attendance') {
      const rows = await prisma.attendanceRecord.findMany({
        take: 5000,
        orderBy: { createdAt: 'desc' },
        include: { student: true, session: { include: { subject: true } } },
      });
      return sendSuccess(res, {
        data: rows.map((r) => ({
          id: r.id,
          date: r.session?.sessionDate ? r.session.sessionDate.toISOString().slice(0, 10) : '',
          session: r.session?.sessionName || '',
          subject: r.session?.subject?.name || '',
          student: r.student?.fullName || '',
          status: r.status,
        })),
      });
    }
    if (type === 'leaves') {
      const rows = await prisma.leaveApplication.findMany({
        take: 2000,
        orderBy: { createdAt: 'desc' },
        include: { student: true, leaveType: true },
      });
      return sendSuccess(res, { data: rows.map(formatLeave) });
    }
    if (type === 'hostels') {
      const rows = await prisma.hostelRoom.findMany({
        where: { deletedAt: null },
        take: 1000,
        include: { hostel: true, block: true },
      });
      return sendSuccess(res, {
        data: rows.map((r) => ({
          id: r.id,
          hostel: r.hostel?.name || '',
          block: r.block?.name || '',
          roomNumber: r.roomNumber,
          floor: r.floor,
          bedCapacity: r.bedCapacity,
          occupancy: r.occupancy,
        })),
      });
    }
    return sendSuccess(res, { data: [] });
  } catch (err) {
    return next(err);
  }
};

const getSettings = async (req, res, next) => {
  try {
    const row = await prisma.systemSetting.findUnique({ where: { key: 'institution_profile' } });
    const settings = row?.value || {
      institutionName: 'Madurai Medical College',
      minAttendancePercentage: 75,
      requireParentApprovalBeforeWarden: true,
    };
    return sendSuccess(res, { data: { settings } });
  } catch (err) {
    return next(err);
  }
};

const updateSettings = async (req, res, next) => {
  try {
    const updated = await prisma.systemSetting.upsert({
      where: { key: 'institution_profile' },
      update: { value: req.body },
      create: { key: 'institution_profile', category: 'general', value: req.body },
    });
    await recordAudit({
      userId: req.user?.id,
      action: 'UPDATE_SETTINGS',
      entity: 'SystemSetting',
      entityId: updated.id,
      details: { key: 'institution_profile', settings: req.body },
      ipAddress: req.ip,
    });
    return sendSuccess(res, { message: 'System settings saved', data: updated.value });
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  listAllLeaves,
  overrideLeave,
  getReports,
  getSettings,
  updateSettings,
};
